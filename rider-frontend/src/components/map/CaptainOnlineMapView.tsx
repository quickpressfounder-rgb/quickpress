import React, { useState, useEffect, useMemo, useRef } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  Bell,
  Crosshair,
  Headphones,
  Menu,
  Power,
  Sparkles,
  Wallet,
} from "lucide-react";
import { LiveDeliveryMap, type GoogleMapLayerType } from "./LiveDeliveryMap";
import { fetchRiderHistory } from "../../api/rider/rider-orders-api";
import { CaptainTripDetailView } from "../history/CaptainTripDetailView";
import type { RiderHistoryEntry } from "../../shared/types/rider";
import { useLanguage } from "../../lib/i18n";
import { triggerHaptic } from "../../lib/captain-audio";
import { resolveRiderPhotoUrl } from "../../api/rider/rider-profile-api";
import { CaptainStoryModal } from "../home/CaptainStoryModal";
import { CaptainStoryStrip } from "../home/CaptainStoryStrip";
import {
  fetchRiderStories,
  fetchRiderBanners,
  type RiderStoryItem,
  type RiderBannerItem,
} from "../../api/rider/promotions-api";

interface CaptainOnlineMapViewProps {
  currentCoords: { lat: number; lng: number } | null;
  todayEarnings?: number;
  todayDeliveries?: number;
  walletBalance?: number;
  captainName?: string;
  pendingOrdersCount?: number;
  notificationCount?: number;
  loading?: boolean;
  onRecenter?: () => void;
  onOpenDrawer?: () => void;
  onOpenNotifications?: () => void;
  onGoOffline?: () => void;
  onOpenWorkZoneInfo?: () => void;
  onOpenOrders?: () => void;
  onOpenRateCard?: () => void;
  isOwnFleetStaff?: boolean;
  employerPartnerName?: string;
  shopCashCollected?: number;
  captainPhoto?: string;
}

export const CaptainOnlineMapView: React.FC<CaptainOnlineMapViewProps> = ({
  currentCoords,
  todayEarnings = 0,
  todayDeliveries = 0,
  walletBalance = 0,
  captainName = "Captain",
  pendingOrdersCount = 0,
  notificationCount = 0,
  loading = false,
  onRecenter,
  onOpenDrawer,
  onOpenNotifications,
  onGoOffline,
  onOpenWorkZoneInfo,
  onOpenOrders,
  onOpenRateCard,
  isOwnFleetStaff = false,
  employerPartnerName = "",
  shopCashCollected = 0,
  captainPhoto,
}) => {
  const navigate = useNavigate();
  const { t } = useLanguage();
  const [mapLayer, setMapLayer] = useState<GoogleMapLayerType>("roadmap");
  const [isDrawerExpanded, setIsDrawerExpanded] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const resolvedPhoto = resolveRiderPhotoUrl(
    captainPhoto ||
      (typeof window !== "undefined" ? window.localStorage.getItem("qp_rider_profile_photo") : "")
  );
  const [isStoryModalOpen, setIsStoryModalOpen] = useState(false);
  const [storyModalIndex, setStoryModalIndex] = useState(0);
  const [showRewardModal, setShowRewardModal] = useState(false);
  const [rewardScratched, setRewardScratched] = useState(false);
  const [onlineMinutesElapsed, setOnlineMinutesElapsed] = useState(1);

  // Swipe / Scroll gesture support for bottom sheet drawer (scroll up to open, scroll down to close)
  const drawerTouchStartYRef = useRef<number | null>(null);
  const drawerScrollRef = useRef<HTMLDivElement | null>(null);

  const handleDrawerTouchStart = (e: React.TouchEvent) => {
    const touch = e.touches[0];
    if (!touch) return;
    drawerTouchStartYRef.current = touch.clientY;
  };

  const handleDrawerTouchMove = (e: React.TouchEvent) => {
    const touch = e.touches[0];
    if (drawerTouchStartYRef.current === null || !touch) return;
    const currentY = touch.clientY;
    const deltaY = currentY - drawerTouchStartYRef.current;

    // Swipe up on collapsed drawer -> open
    if (!isDrawerExpanded && deltaY < -20) {
      triggerHaptic(20);
      setIsDrawerExpanded(true);
      drawerTouchStartYRef.current = null;
    }
    // Swipe down on expanded drawer -> close (only when scroll position is at the top)
    else if (isDrawerExpanded && deltaY > 30) {
      if (!drawerScrollRef.current || drawerScrollRef.current.scrollTop <= 5) {
        triggerHaptic(20);
        setIsDrawerExpanded(false);
        drawerTouchStartYRef.current = null;
      }
    }
  };

  const handleDrawerTouchEnd = () => {
    drawerTouchStartYRef.current = null;
  };

  const handleDrawerWheel = (e: React.WheelEvent) => {
    if (!isDrawerExpanded && e.deltaY > 5) {
      setIsDrawerExpanded(true);
    } else if (isDrawerExpanded && e.deltaY < -10) {
      if (!drawerScrollRef.current || drawerScrollRef.current.scrollTop <= 0) {
        setIsDrawerExpanded(false);
      }
    }
  };

  useEffect(() => {
    const timer = setInterval(() => {
      setOnlineMinutesElapsed((m) => m + 1);
    }, 60000);
    return () => clearInterval(timer);
  }, []);

  const [stories, setStories] = useState<RiderStoryItem[]>([]);
  const [banners, setBanners] = useState<RiderBannerItem[]>([]);

  // Last completed trip & detail modal state (Real orders only)
  const [lastTrip, setLastTrip] = useState<RiderHistoryEntry | null>(null);
  const [selectedTripForDetail, setSelectedTripForDetail] = useState<RiderHistoryEntry | null>(null);

  useEffect(() => {
    let active = true;
    fetchRiderHistory()
      .then((history) => {
        if (!active) return;
        if (Array.isArray(history) && history.length > 0) {
          const completed =
            history.find((t) => t.outcome === "completed" || t["status"] === "completed") || history[0];
          setLastTrip(completed || null);
        } else {
          setLastTrip(null);
        }
      })
      .catch(() => {
        if (active) setLastTrip(null);
      });
    return () => {
      active = false;
    };
  }, []);

  // Fetch dynamic stories & offer banners from Promotions Hub
  useEffect(() => {
    let active = true;
    fetchRiderStories()
      .then((res) => {
        if (!active) return;
        if (Array.isArray(res) && res.length > 0) setStories(res);
      })
      .catch(() => {});

    fetchRiderBanners()
      .then((res) => {
        if (!active) return;
        if (Array.isArray(res) && res.length > 0) setBanners(res);
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, []);



  // Toggle map layer (Day Roadmap -> Night Dark -> Satellite)
  const handleToggleLayer = () => {
    triggerHaptic(40);
    setMapLayer((prev) => {
      if (prev === "roadmap") return "night";
      if (prev === "night") return "satellite";
      return "roadmap";
    });
  };

  const memoizedRiderLocation = useMemo(() => {
    if (!currentCoords?.lat || !currentCoords?.lng) return null;
    return { lat: currentCoords.lat, lng: currentCoords.lng, label: t("You (Captain)") };
  }, [currentCoords?.lat, currentCoords?.lng, t]);

  return (
    <div className="relative flex flex-col flex-1 w-full h-full bg-white text-zinc-900 select-none overflow-hidden font-sans">
      {/* 1. FULL-BLEED MAP CANVAS */}
      <div className="absolute inset-0 size-full z-0">
        <LiveDeliveryMap
          riderLocation={memoizedRiderLocation}
          phase="online"
          heightClassName="h-full w-full"
          showControls={false}
          showSurgePins={false}
          isRapidoTheme={true}
          activeLayerOverride={mapLayer}
          onLayerChange={setMapLayer}
        />
      </div>

      {/* 2. FLOATING CLEAN TOP BAR: ONLY MENU & NOTIFICATION (FREE-SIZE MAP) */}
      <div
        className="absolute top-0 left-0 right-0 z-20 px-4 flex flex-col gap-2.5 pointer-events-none"
        style={{ paddingTop: "max(calc(env(safe-area-inset-top, 0px) + 12px), 44px)" }}
      >
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => {
              triggerHaptic(25);
              onOpenDrawer?.();
            }}
            aria-label={t("Open Navigation Menu")}
            className="pointer-events-auto relative flex items-center justify-center size-10 rounded-full bg-white/95 shadow-sm border border-slate-200/80 text-slate-900 active:scale-95 transition-all cursor-pointer"
          >
            {resolvedPhoto && !avatarFailed ? (
              <>
                <img
                  src={resolvedPhoto}
                  alt={captainName}
                  onError={() => setAvatarFailed(true)}
                  className="size-full rounded-full object-cover"
                />
                <span className="absolute -bottom-0.5 -right-0.5 flex size-4 items-center justify-center rounded-full bg-white border border-slate-200 shadow-2xs">
                  <Menu className="size-2.5 text-slate-800 stroke-[2.5]" />
                </span>
              </>
            ) : (
              <Menu className="size-5 stroke-[2.2]" />
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic(25);
              onOpenNotifications?.();
            }}
            aria-label={t("Notifications")}
            className="pointer-events-auto relative flex items-center justify-center size-10 rounded-full bg-white/95 shadow-sm border border-slate-200/80 text-slate-900 active:scale-95 transition-all cursor-pointer"
          >
            <Bell className="size-5 stroke-[2.1]" />
            {notificationCount > 0 && (
              <span className="absolute -top-0.5 -right-0.5 flex items-center justify-center min-w-[17px] h-[17px] px-1 text-[10px] font-bold text-white bg-emerald-600 rounded-full border-2 border-white tabular-nums">
                {notificationCount}
              </span>
            )}
          </button>
        </div>

        {/* Floating Live Dispatch Alert (if pending orders exist) */}
        {pendingOrdersCount > 0 && (
          <div
            onClick={onOpenOrders}
            className="pointer-events-auto cursor-pointer animate-in slide-in-from-top-2 duration-200 flex items-center justify-between px-3.5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-2xl shadow-lg font-bold text-xs active:scale-98 transition-all"
          >
            <div className="flex items-center gap-2">
              <span className="flex size-2 rounded-full bg-white animate-ping" />
              <span className="font-bold">
                {pendingOrdersCount > 1
                  ? t("{count} New Dispatch Offers Available!", { count: pendingOrdersCount })
                  : t("{count} New Dispatch Offer Available!", { count: pendingOrdersCount })}
              </span>
            </div>
            <span className="bg-white/20 px-2.5 py-0.5 rounded-full text-[11px] font-bold">
              {t("View")}
            </span>
          </div>
        )}
      </div>

      {/* 3. FLOATING MAP CONTROLS (Right Edge: Recenter & SOS) */}

      {/* Right Edge: Recenter & SOS Siren Buttons */}
      <div
        className={`absolute bottom-[280px] right-3.5 z-30 flex flex-col gap-2.5 pointer-events-auto select-none transition-all duration-300 ${
          isDrawerExpanded ? "opacity-0 pointer-events-none translate-y-3" : "opacity-100 pointer-events-auto translate-y-0"
        }`}
      >
        {/* Blue Crosshair / Recenter Button */}
        <button
          type="button"
          onClick={() => {
            triggerHaptic(40);
            if (onRecenter) onRecenter();
          }}
          className="flex size-11 items-center justify-center rounded-full bg-white shadow-md border border-zinc-200/80 text-blue-600 active:scale-90 transition-transform cursor-pointer"
          title={t("Recenter on Captain")}
        >
          <Crosshair className="size-5 text-blue-600 stroke-[2.4]" />
        </button>

        {/* Red SOS / Emergency Siren Button with Radiating Rays */}
        <button
          type="button"
          onClick={() => {
            triggerHaptic(40);
            navigate({ to: "/help" });
          }}
          className="flex size-11 items-center justify-center rounded-full bg-white shadow-md border border-zinc-200/80 text-red-600 active:scale-90 transition-transform cursor-pointer"
          title={t("24/7 SOS Helpline")}
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#DC2626" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M7 18V11C7 8.24 9.24 6 12 6C14.76 6 17 8.24 17 11V18" />
            <path d="M5 18H19V20H5Z" />
            <path d="M12 2V4" />
            <path d="M4 8L5.5 9.5" />
            <path d="M20 8L18.5 9.5" />
            <path d="M2 13H4" />
            <path d="M20 13H22" />
          </svg>
        </button>
      </div>

      {/* 4. RAPIDO BOTTOM SHEET DRAWER (Scroll/Swipe Up to Open, Scroll Down to Close - No Tap Toggle) */}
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

        {/* Dynamic Story / Highlight Bubbles Row (Horizontal Scroll) */}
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

        {/* Online Radar Status Row + Go Offline Button */}
        <div className="px-4 pt-1 pb-2.5 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="size-2.5 rounded-full bg-emerald-500 animate-pulse shrink-0" />
              <span className="text-sm font-bold text-slate-950 truncate">
                {isOwnFleetStaff
                  ? `${employerPartnerName || t("Partner Store")} · ${t("Store Staff Queue")}`
                  : t("Looking for nearby orders")}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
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

          {onGoOffline && (
            <button
              type="button"
              disabled={loading}
              onClick={() => {
                triggerHaptic(30);
                onGoOffline();
              }}
              className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold active:scale-95 transition cursor-pointer"
            >
              <Power className="size-3.5" />
              <span>{loading ? t("Updating...") : t("Go Offline")}</span>
            </button>
          )}
        </div>

        {/* Quick Actions Header & Card */}
        <div className="px-4 pb-2">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                triggerHaptic(20);
                navigate({ to: "/wallet" });
              }}
              className="flex items-center gap-2.5 px-3.5 h-[52px] rounded-2xl bg-emerald-50/70 hover:bg-emerald-50 border border-emerald-200 active:scale-95 transition-all cursor-pointer flex-1 min-w-0"
              aria-label={isOwnFleetStaff ? t("Shop Cash Held") : t("Wallet Balance")}
            >
              <div className="size-8 rounded-full bg-white border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
                <Wallet className="w-4 h-4" />
              </div>
              <div className="text-left min-w-0">
                <p className="text-[11px] font-semibold text-slate-500 truncate">
                  {isOwnFleetStaff ? t("Shop Cash Held") : t("Wallet")}
                </p>
                <p className="text-xs font-bold text-slate-950 font-mono truncate tabular-nums">
                  ₹{Number(isOwnFleetStaff ? shopCashCollected : walletBalance || 0).toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
                </p>
              </div>
            </button>

            {isOwnFleetStaff ? (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(20);
                  if (onOpenOrders) onOpenOrders();
                  else navigate({ to: "/orders" });
                }}
                className="flex items-center gap-2.5 px-3.5 h-[52px] rounded-2xl bg-slate-50 hover:bg-slate-100 border border-slate-200 active:scale-95 transition-all cursor-pointer flex-1 min-w-0"
                aria-label={t("All Trips")}
              >
                <div className="size-8 rounded-full bg-white border border-slate-200 text-slate-700 flex items-center justify-center shrink-0 font-bold text-xs">
                  {todayDeliveries}
                </div>
                <div className="text-left min-w-0">
                  <p className="text-xs font-bold text-slate-950 truncate">{t("Store Orders")}</p>
                  <p className="text-[11px] text-slate-500 font-medium truncate">{t("View Queue")}</p>
                </div>
              </button>
            ) : (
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
                className="flex items-center gap-2.5 px-3.5 h-[52px] rounded-2xl bg-slate-50 hover:bg-slate-100 border border-slate-200 active:scale-95 transition-all cursor-pointer flex-1 min-w-0"
                aria-label={t("Rate Card")}
              >
                <div className="size-8 rounded-full bg-white border border-slate-200 text-slate-700 flex items-center justify-center shrink-0 font-bold text-xs">
                  ₹
                </div>
                <div className="text-left min-w-0">
                  <p className="text-xs font-bold text-slate-950 truncate">{t("Rate Card")}</p>
                  <p className="text-[11px] text-slate-500 font-medium truncate">{t("View rates")}</p>
                </div>
              </button>
            )}
          </div>

          {/* Expanded Drawer Content (Shown when scrolled up) */}
          {isDrawerExpanded && (
            <div className="space-y-4 pt-3 animate-in fade-in duration-200">
              {/* DYNAMIC BLUE OFFER BANNER */}
              {!isOwnFleetStaff && banners[0] && (() => {
                const primaryBanner = banners[0];
                return (
                <div className="relative overflow-hidden rounded-3xl bg-gradient-to-b from-[#0B2579] via-[#0E359E] to-[#08184C] p-5 text-white shadow-xl border border-blue-400/20">
                  <div className="absolute inset-0 pointer-events-none opacity-40 bg-[radial-gradient(circle_at_top,_var(--tw-gradient-stops))] from-blue-300 via-transparent to-transparent" />
                  
                  
                  

                  <div className="relative z-10 flex flex-col items-center text-center space-y-4">
                    <div className="relative flex items-center justify-center w-full pt-1 pb-2">
                      <div className="relative -mr-3 transform -rotate-12 size-16 sm:size-18 rounded-2xl bg-gradient-to-b from-indigo-500 to-purple-800 border-2 border-indigo-300/40 p-2 shadow-lg flex flex-col items-center justify-center">
                        <span className="text-white/80 font-serif font-black text-xl leading-none">₹</span>
                      </div>
                      <div className="relative z-10 size-20 sm:size-22 rounded-2xl bg-gradient-to-b from-violet-600 to-indigo-900 border-2 border-amber-300/60 p-2 shadow-2xl flex flex-col items-center justify-center">
                        <div className="flex items-center justify-center size-7 rounded-full bg-white/10 mb-1 border border-white/20">
                          <Sparkles className="size-4 text-amber-300" />
                        </div>
                        <span className="text-white font-serif font-black text-2xl leading-none tabular-nums">
                          ₹{primaryBanner.rewardAmount || 10}
                        </span>
                      </div>
                      <div className="relative -ml-3 transform rotate-12 size-16 sm:size-18 rounded-2xl bg-gradient-to-b from-indigo-500 to-purple-800 border-2 border-indigo-300/40 p-2 shadow-lg flex flex-col items-center justify-center">
                        <span className="text-white/80 font-serif font-black text-xl leading-none">₹</span>
                      </div>
                      <div className="absolute -bottom-1 left-12 flex flex-col items-center filter drop-shadow-[0_4px_8px_rgba(0,0,0,0.5)]">
                        <div className="size-11 rounded-full bg-gradient-to-tr from-amber-600 via-yellow-400 to-amber-200 border-2 border-amber-100 flex items-center justify-center text-amber-950 font-black text-base shadow-md">
                          ₹
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic(40);
                        if (primaryBanner.actionType === "google_form" || primaryBanner.ctaLink?.startsWith("http")) {
                          window.open(primaryBanner.ctaLink, "_blank");
                        } else if (primaryBanner.actionType === "internal_route" && primaryBanner.ctaLink) {
                          navigate({ to: primaryBanner.ctaLink as any });
                        } else {
                          setShowRewardModal(true);
                        }
                      }}
                      className="w-full max-w-xs py-3 px-8 rounded-full bg-gradient-to-r from-amber-400 to-yellow-400 hover:from-amber-300 hover:to-yellow-300 active:scale-95 text-zinc-950 font-black text-base shadow-lg transition-all cursor-pointer tracking-wide"
                    >
                      {primaryBanner.ctaText ? t(primaryBanner.ctaText) : t("Tap to earn")}
                    </button>
                  </div>
                </div>
                );
              })()}

              {/* ADDITIONAL QUICK ACTION BUTTONS */}
              <div className={`grid ${isOwnFleetStaff ? "grid-cols-1" : "grid-cols-2"} gap-2.5`}>
                {!isOwnFleetStaff && (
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
                )}

                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(20);
                    navigate({ to: "/help" });
                  }}
                  className="flex items-center gap-3 p-3 rounded-2xl border border-zinc-200/80 bg-zinc-50 hover:bg-zinc-100 active:scale-95 transition-all cursor-pointer text-left"
                >
                  <div className="size-9 rounded-xl bg-blue-100 flex items-center justify-center text-blue-700 font-bold text-sm">
                    <Headphones className="size-4.5" />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-zinc-900">{t("Captain Help")}</p>
                    <p className="text-[10px] text-zinc-500">{t("24x7 Priority Support")}</p>
                  </div>
                </button>
              </div>

              {/* FOOTER: PROUDLY MADE IN INDIA & CRAFTED IN UTTAR PRADESH */}
              <div className="pt-4 pb-4 text-center select-none flex flex-col items-center">
                <div className="flex items-center justify-center gap-1 text-xs font-black text-zinc-800 mb-2">
                  <span>{t("Proudly made")}</span>
                  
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

      {/* 4. INSTAGRAM/RAPIDO STYLE FULL-SCREEN STORY PLAYER MODAL */}
      <CaptainStoryModal
        isOpen={isStoryModalOpen}
        initialIndex={storyModalIndex}
        stories={stories}
        onClose={() => setIsStoryModalOpen(false)}
      />

      {/* 5. "TAP TO EARN" REWARD SCRATCH CARD MODAL */}
      {showRewardModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="w-full max-w-xs bg-white rounded-3xl p-6 shadow-2xl text-center space-y-4 animate-in zoom-in-95 duration-200 border border-zinc-200">
            <div className="flex justify-between items-center pb-1">
              <span className="text-[10px] font-black uppercase tracking-wider text-amber-600 bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200">
                {t("Captain Mystery Reward")}
              </span>
              <button
                type="button"
                onClick={() => {
                  setShowRewardModal(false);
                  setRewardScratched(false);
                }}
                className="size-7 rounded-full bg-zinc-100 hover:bg-zinc-200 text-zinc-600 flex items-center justify-center cursor-pointer"
                aria-label={t("Close")}
              >
                ✕
              </button>
            </div>

            <div
              onClick={() => {
                triggerHaptic([40, 80, 120]);
                setRewardScratched(true);
              }}
              className={`p-6 rounded-2xl cursor-pointer transition-all border-2 ${
                rewardScratched
                  ? "bg-gradient-to-br from-amber-50 to-yellow-100 border-amber-400 shadow-inner"
                  : "bg-gradient-to-br from-indigo-700 to-purple-900 border-indigo-400 text-white shadow-xl hover:scale-102 active:scale-98"
              }`}
            >
              {!rewardScratched ? (
                <div className="space-y-2">
                  <div className="size-12 rounded-xl bg-amber-100 flex items-center justify-center text-amber-600 font-black text-lg mx-auto">QP</div>
                  <p className="text-sm font-black text-amber-300 uppercase">
                    {t("Tap to Reveal Offer")}
                  </p>
                  <p className="text-[10px] text-white/70">
                    {t("Check live daily milestone rewards & quest bonuses")}
                  </p>
                </div>
              ) : (
                <div className="space-y-1 animate-in zoom-in-75 duration-200">
                  <div className="size-12 rounded-xl bg-emerald-100 flex items-center justify-center text-emerald-600 font-black text-lg mx-auto">₹</div>
                  <p className="text-xs font-bold text-amber-800">{t("Milestone Quest Bonus")}</p>
                  <p className="text-2xl font-black text-zinc-950">
                    ₹{banners[0]?.rewardAmount || 10}+ {t("Per Goal")}
                  </p>
                  <p className="text-[10px] text-emerald-700 font-bold">
                    {t("Complete active quests to claim directly to wallet")}
                  </p>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                setShowRewardModal(false);
                setRewardScratched(false);
                navigate({ to: "/incentives" });
              }}
              className="w-full py-3 rounded-2xl bg-[#16A34A] hover:bg-emerald-700 text-white font-bold text-xs transition-all cursor-pointer"
            >
              {t("View Live Quests & Claim")}
            </button>
          </div>
        </div>
      )}

      {/* 7. FULL ORDER / TRIP DETAIL VIEW MODAL */}
      {selectedTripForDetail && (
        <div className="fixed inset-0 z-50 bg-white overflow-y-auto">
          <CaptainTripDetailView
            trip={selectedTripForDetail}
            onBack={() => setSelectedTripForDetail(null)}
          />
        </div>
      )}
    </div>
  );
};

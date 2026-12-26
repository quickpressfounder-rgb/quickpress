import React, { useState } from "react";
import { Bell, ChevronDown, ChevronUp, MapPin, Menu, Wallet, History, ArrowUpRight } from "lucide-react";
import { useLanguage } from "../../lib/i18n";
import { isAudioMuted, toggleAudioMuted, triggerHaptic } from "../../lib/captain-audio";
import { resolveRiderPhotoUrl } from "../../api/rider/rider-profile-api";
import { toast } from "sonner";

interface CaptainTopBarProps {
  isOnline: boolean;
  onToggleDuty: () => void;
  onOpenDrawer: () => void;
  onOpenNotifications?: () => void;
  onOpenEarnings?: () => void;
  onOpenLocation?: () => void;
  onOpenRateCard?: () => void;
  todayEarnings?: number;
  todayDeliveries?: number;
  walletBalance?: number;
  lastOrderEarnings?: number;
  notificationCount?: number;
  loading?: boolean;
  isOwnFleetStaff?: boolean;
  employerPartnerName?: string;
  shopCashCollected?: number;
  captainPhoto?: string;
}

export const CaptainTopBar: React.FC<CaptainTopBarProps> = ({
  isOnline,
  onToggleDuty,
  onOpenDrawer,
  onOpenNotifications,
  onOpenEarnings,
  onOpenLocation,
  onOpenRateCard,
  todayEarnings = 0,
  todayDeliveries = 0,
  walletBalance = 0,
  lastOrderEarnings = 0,
  notificationCount = 0,
  loading = false,
  isOwnFleetStaff = false,
  employerPartnerName = "",
  shopCashCollected = 0,
  captainPhoto,
}) => {
  const { t } = useLanguage();
  const [isEarningsExpanded, setIsEarningsExpanded] = useState(false);
  const [muted, setMuted] = useState(() => isAudioMuted());
  const [avatarFailed, setAvatarFailed] = useState(false);
  const resolvedPhoto = resolveRiderPhotoUrl(
    captainPhoto ||
      (typeof window !== "undefined" ? window.localStorage.getItem("qp_rider_profile_photo") : "")
  );

  const handleToggleSound = () => {
    triggerHaptic(30);
    const next = toggleAudioMuted();
    setMuted(next);
  };

  const handleDutyClick = () => {
    triggerHaptic(45);
    onToggleDuty();
  };

  return (
    <div className="sticky top-0 z-40 w-full select-none bg-white border-b border-slate-100">
      {/* 1. Clean Top Header Bar: ONLY Menu Left & Notifications Right */}
      <header
        className="flex items-center justify-between px-4 pb-2.5 bg-white"
        style={{ paddingTop: "max(calc(env(safe-area-inset-top, 0px) + 14px), 52px)" }}
      >
        {/* Left: Circular Menu / Captain Avatar Button */}
        <button
          type="button"
          onClick={() => {
            triggerHaptic(25);
            onOpenDrawer();
          }}
          aria-label={t("Open Navigation Menu")}
          className="relative flex items-center justify-center size-10 rounded-full bg-slate-100 hover:bg-slate-200/70 text-slate-900 active:scale-95 transition-all cursor-pointer border border-slate-200/80"
        >
          {resolvedPhoto && !avatarFailed ? (
            <>
              <img
                src={resolvedPhoto}
                alt={t("Captain")}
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

        {/* Right: Circular Notifications Button */}
        <button
          type="button"
          onClick={() => {
            triggerHaptic(25);
            if (onOpenNotifications) onOpenNotifications();
          }}
          aria-label={t("Notifications")}
          className="relative flex items-center justify-center size-10 rounded-full bg-slate-100 hover:bg-slate-200/70 text-slate-900 active:scale-95 transition-all cursor-pointer"
        >
          <Bell className="size-5 text-slate-900 stroke-[2.1]" />
          {notificationCount > 0 && (
            <span className="absolute -top-0.5 -right-0.5 flex items-center justify-center min-w-[17px] h-[17px] px-1 text-[10px] font-bold text-white bg-emerald-600 rounded-full border-2 border-white tabular-nums">
              {notificationCount}
            </span>
          )}
        </button>
      </header>

      {/* 2. Clean Today's Earnings Strip */}
      <div className="w-full bg-slate-50/80 border-t border-slate-100">
        <button
          type="button"
          onClick={() => {
            triggerHaptic(20);
            setIsEarningsExpanded((prev) => !prev);
          }}
          className="w-full flex items-center justify-between px-4 py-2 text-[#1E293B] active:bg-[#DCE8FD] transition-colors cursor-pointer"
        >
          <span className="text-[13px] font-semibold text-zinc-800 tracking-tight truncate">
            {isOwnFleetStaff
              ? `${employerPartnerName || t("Partner Store")} · ${t("Store Staff")}`
              : t("earnings.todayEarnings", "Today's Earnings")}
          </span>
          <div className="flex items-center gap-1">
            <span className="text-[15px] font-extrabold text-zinc-950 tabular-nums">
              {isOwnFleetStaff
                ? `${t("Cash")} ₹${Number(shopCashCollected || 0).toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`
                : `₹${todayEarnings.toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`}
            </span>
            {isEarningsExpanded ? (
              <ChevronUp className="size-4 text-zinc-800 stroke-[2.5]" />
            ) : (
              <ChevronDown className="size-4 text-zinc-800 stroke-[2.5]" />
            )}
          </div>
        </button>

        {/* Expandable 3-Card Dropdown (Video 00:00 & 00:14) */}
        {isEarningsExpanded && (
          <div className="px-3 pb-3 pt-1 animate-in slide-in-from-top-2 duration-200 space-y-2.5">
            {isOwnFleetStaff ? (
              <div className="grid grid-cols-2 gap-2">
                <div
                  onClick={() => {
                    triggerHaptic(20);
                    if (onOpenEarnings) onOpenEarnings();
                  }}
                  className="bg-white p-2.5 rounded-2xl border border-zinc-200/90 shadow-2xs flex flex-col justify-between cursor-pointer active:scale-95 transition-transform"
                >
                  <div className="flex items-center justify-between text-zinc-400 mb-1">
                    <span className="text-[10px] font-bold text-zinc-600 truncate">{t("Shop Cash Held")}</span>
                    <Wallet className="size-3 text-emerald-600" />
                  </div>
                  <span className="text-sm font-extrabold text-zinc-950 truncate tabular-nums">
                    ₹{Number(shopCashCollected || 0).toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
                  </span>
                </div>

                <div
                  onClick={() => {
                    triggerHaptic(20);
                    if (onOpenEarnings) onOpenEarnings();
                  }}
                  className="bg-white p-2.5 rounded-2xl border border-zinc-200/90 shadow-2xs flex flex-col justify-between cursor-pointer active:scale-95 transition-transform"
                >
                  <div className="flex items-center justify-between text-zinc-400 mb-1">
                    <span className="text-[10px] font-bold text-zinc-600 truncate">{t("Today's Deliveries")}</span>
                    <History className="size-3 text-blue-600" />
                  </div>
                  <span className="text-sm font-extrabold text-zinc-950 truncate tabular-nums">
                    {todayDeliveries}
                  </span>
                </div>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-3 gap-2">
                  {/* Card 1: Balance */}
                  <div
                    onClick={() => {
                      triggerHaptic(20);
                      if (onOpenEarnings) onOpenEarnings();
                    }}
                    className="bg-white p-2.5 rounded-2xl border border-zinc-200/90 shadow-2xs flex flex-col justify-between cursor-pointer active:scale-95 transition-transform"
                  >
                    <div className="flex items-center justify-between text-zinc-400 mb-1">
                      <span className="text-[10px] font-bold text-zinc-600 truncate">{t("Balance")}</span>
                      <Wallet className="size-3 text-emerald-600" />
                    </div>
                    <span className="text-sm font-extrabold text-zinc-950 truncate tabular-nums">
                      ₹{walletBalance.toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
                    </span>
                  </div>

                  {/* Card 2: Today's Earnings */}
                  <div
                    onClick={() => {
                      triggerHaptic(20);
                      if (onOpenEarnings) onOpenEarnings();
                    }}
                    className="bg-white p-2.5 rounded-2xl border border-zinc-200/90 shadow-2xs flex flex-col justify-between cursor-pointer active:scale-95 transition-transform"
                  >
                    <div className="flex items-center justify-between text-zinc-400 mb-1">
                      <span className="text-[10px] font-bold text-zinc-600 truncate">{t("Today's")}</span>
                      <span className="text-[10px] font-black text-blue-600">₹</span>
                    </div>
                    <span className="text-sm font-extrabold text-zinc-950 truncate tabular-nums">
                      ₹{todayEarnings.toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
                    </span>
                  </div>

                  {/* Card 3: Last Order Earnings */}
                  <div
                    onClick={() => {
                      triggerHaptic(20);
                      if (onOpenEarnings) onOpenEarnings();
                    }}
                    className="bg-white p-2.5 rounded-2xl border border-zinc-200/90 shadow-2xs flex flex-col justify-between cursor-pointer active:scale-95 transition-transform"
                  >
                    <div className="flex items-center justify-between text-zinc-400 mb-1">
                      <span className="text-[10px] font-bold text-zinc-600 truncate">{t("Last Order")}</span>
                      <History className="size-3 text-amber-500" />
                    </div>
                    <span className="text-sm font-extrabold text-zinc-950 truncate tabular-nums">
                      ₹{lastOrderEarnings.toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
                    </span>
                  </div>
                </div>

                {/* View Rate Card Link */}
                <div className="flex items-center justify-center pt-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic(20);
                      if (onOpenRateCard) onOpenRateCard();
                    }}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-700 hover:text-blue-900 active:scale-95 transition-all cursor-pointer py-1 px-3 rounded-lg hover:bg-blue-100/50"
                  >
                    <ArrowUpRight className="size-3.5 stroke-[2.5]" />
                    <span>{t("View Rate Card")}</span>
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
};


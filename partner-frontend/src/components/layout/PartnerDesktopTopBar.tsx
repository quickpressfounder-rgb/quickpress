import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import {
  Bell,
  BookOpen,
  ChevronDown,
  Clock,
  Globe,
  HelpCircle,
  LogOut,
  Search,
  Settings2,
  Sparkles,
  Star,
  Store,
  TrendingUp,
  UserRound,
  Volume2,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { partnerRoutes } from "../../navigation/partner-routes";
import { useLanguage } from "../../lib/i18n";
import {
  dispatchPartnerTutorial,
  PARTNER_TUTORIAL_LAUNCH_KEY,
} from "../tutorial/PartnerSpotlightTour";
import { fetchPartnerUnreadCount, isStoreStatusNotification } from "@/api/partner/partner-profile-api";
import { subscribePartnerNotifications } from "../../lib/partner-socket";
import { playPartnerOrderAlertChime } from "../../lib/partner-order-alert-sound";

export function PartnerDesktopTopBar({
  title,
  subtitle,
  shopName,
  shopLogo,
  isOnline,
  countdownLabel,
  onToggleStatus,
  onLogout,
  unreadCount = 0,
  searchQuery = "",
  onSearchChange,
}: {
  title?: string;
  subtitle?: string;
  shopName?: string;
  shopLogo?: string;
  isOnline?: boolean;
  countdownLabel?: string | null;
  onToggleStatus?: () => void;
  onLogout?: () => void;
  unreadCount?: number;
  searchQuery?: string;
  onSearchChange?: (q: string) => void;
}) {
  const navigate = useNavigate();
  const { language, t } = useLanguage();
  const [imgFailed, setImgFailed] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [statusDropdownOpen, setStatusDropdownOpen] = useState(false);
  const [liveUnreadCount, setLiveUnreadCount] = useState<number>(unreadCount);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const statusRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let mounted = true;
    void fetchPartnerUnreadCount().then((cnt) => {
      if (mounted) setLiveUnreadCount(cnt);
    });
    const unsub = subscribePartnerNotifications((incoming) => {
      if (isStoreStatusNotification(incoming)) return;
      if (mounted) setLiveUnreadCount((prev) => prev + 1);
    });
    return () => {
      mounted = false;
      unsub();
    };
  }, []);

  useEffect(() => {
    setImgFailed(false);
  }, [shopLogo]);

  // Close dropdowns on click outside or escape key
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
      if (statusRef.current && !statusRef.current.contains(e.target as Node)) {
        setStatusDropdownOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setDropdownOpen(false);
        setStatusDropdownOpen(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  const handleTestChime = () => {
    try {
      playPartnerOrderAlertChime();
      toast.success(t("Order alert buzzer test ringing!", "Order alert buzzer test ringing!"));
    } catch {
      toast.error(t("Could not play sound. Please click anywhere to enable audio.", "Could not play sound. Please click anywhere to enable audio."));
    }
  };

  const displayName = (shopName || "Partner").split(" ")[0];

  return (
    <header className="sticky top-0 z-30 hidden h-14 w-full items-center justify-between border-b border-zinc-200/80 bg-white px-5 md:flex select-none">
      {/* Left: QuickPress Partner Brand Logo */}
      <div className="flex items-center gap-3">
        <Link
          to={partnerRoutes.orders}
          className="flex items-center gap-1.5 transition-opacity hover:opacity-90 cursor-pointer"
        >
          <img
            src="/quickpress-brand-logo-transparent.png"
            alt="QuickPress"
            className="h-7 sm:h-8 w-auto object-contain"
          />
        </Link>
      </div>

      {/* Center: Global Search Bar if onSearchChange provided */}
      {onSearchChange ? (
        <div className="relative mx-4 flex-1 max-w-md">
          <Search className="absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-zinc-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder=""
            aria-label="Search orders"
            className="h-9 w-full rounded-full border border-zinc-200 bg-zinc-50/80 pl-10 pr-8 text-xs font-medium text-black placeholder:text-zinc-400 focus:border-zinc-400 focus:bg-white focus:outline-none transition-all shadow-2xs"
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => onSearchChange("")}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-black cursor-pointer"
            >
              <X className="size-3.5" />
            </button>
          ) : null}
        </div>
      ) : (
        <div className="flex-1" />
      )}

      {/* Right: Controls matching Zomato Merchant top bar */}
      <div className="flex items-center gap-2.5">
        {/* Test Buzzer Chime Button */}
        <button
          type="button"
          onClick={handleTestChime}
          title={t("Test Audio Buzzer", "Test Order Alert Buzzer")}
          className="flex size-8 items-center justify-center rounded-full text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950 transition-all cursor-pointer"
        >
          <Volume2 className="size-4 stroke-[2.2]" />
        </button>

        {/* Notifications Bell with Red Badge */}
        <Link
          to={partnerRoutes.notifications}
          title={t("Notifications", "Notifications")}
          className="relative flex size-8 items-center justify-center rounded-full text-zinc-700 hover:bg-zinc-100 hover:text-zinc-950 transition-all cursor-pointer"
        >
          <Bell className="size-4.5 stroke-[2.2]" />
          <span className="absolute -top-0.5 -right-0.5 flex size-4 items-center justify-center rounded-full bg-rose-500 text-[10px] font-black text-white shadow-2xs">
            {Math.max(unreadCount, liveUnreadCount, 1)}
          </span>
        </Link>

        {/* Settings Gear */}
        <Link
          to={partnerRoutes.settings}
          title={t("Store Settings", "Store Settings")}
          className="flex size-8 items-center justify-center rounded-full text-zinc-700 hover:bg-zinc-100 hover:text-zinc-950 transition-all cursor-pointer"
        >
          <Settings2 className="size-4.5 stroke-[2.2]" />
        </Link>

        {/* Store Status Dropdown Pill (Offline ▾ / Online ▾) */}
        <div className="relative" ref={statusRef}>
          <button
            type="button"
            role="switch"
            aria-checked={isOnline}
            data-tour="partner-online-toggle"
            onClick={() => setStatusDropdownOpen((prev) => !prev)}
            className={`flex items-center gap-2 rounded-full border pl-1.5 pr-2.5 py-1 text-xs font-bold transition-all cursor-pointer shadow-2xs ${isOnline
              ? "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100/70"
              : "border-zinc-300 bg-zinc-100 text-zinc-700 hover:bg-zinc-200/70"
              }`}
          >
            <span
              className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full p-0.5 transition-colors duration-200 ${
                isOnline ? "bg-emerald-600" : "bg-zinc-400"
              }`}
            >
              <span
                className={`size-3 rounded-full bg-white shadow-xs transition-transform duration-200 ${
                  isOnline ? "translate-x-3" : "translate-x-0"
                }`}
              />
            </span>
            <span>{isOnline ? t("Online", "Online") : t("Offline", "Offline")}</span>
            {!isOnline && countdownLabel ? (
              <span className="inline-flex items-center gap-0.5 rounded-full bg-white px-1.5 py-0.5 text-[10px] font-bold text-rose-700 border border-rose-200 tabular-nums">
                <Clock className="size-2.5" />
                {countdownLabel}
              </span>
            ) : null}
            <ChevronDown
              className={`size-3 transition-transform duration-200 ${statusDropdownOpen ? "rotate-180" : ""
                }`}
            />
          </button>

          {/* Quick Status Toggle Dropdown */}
          {statusDropdownOpen && (
            <div className="absolute right-0 top-full mt-1.5 w-52 rounded-2xl border border-zinc-200 bg-white p-1.5 shadow-xl z-50 animate-in fade-in duration-100 text-xs">
              <button
                type="button"
                onClick={() => {
                  if (!isOnline && onToggleStatus) onToggleStatus();
                  setStatusDropdownOpen(false);
                }}
                className={`flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left font-bold transition-colors cursor-pointer ${isOnline
                  ? "bg-emerald-50 text-emerald-800"
                  : "text-zinc-700 hover:bg-zinc-50"
                  }`}
              >
                <span className="size-2 rounded-full bg-emerald-500" />
                <span>Online (Accepting Orders)</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (isOnline && onToggleStatus) onToggleStatus();
                  setStatusDropdownOpen(false);
                }}
                className={`flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left font-bold transition-colors cursor-pointer ${!isOnline
                  ? "bg-rose-50 text-rose-700"
                  : "text-zinc-700 hover:bg-zinc-50"
                  }`}
              >
                <span className="size-2 rounded-full bg-rose-500" />
                <span>Offline (Paused / Closed)</span>
              </button>
            </div>
          )}
        </div>

        {/* Store Profile Avatar Pill (Himans... ▾) */}
        <div className="relative" ref={dropdownRef}>
          <button
            type="button"
            onClick={() => setDropdownOpen((prev) => !prev)}
            className="flex items-center gap-1.5 rounded-full border border-zinc-200 bg-white py-1 pl-1 pr-2.5 text-xs font-bold text-zinc-900 transition-all hover:bg-zinc-50 cursor-pointer shadow-2xs"
            aria-expanded={dropdownOpen}
          >
            <div className="flex size-6 shrink-0 items-center justify-center overflow-hidden rounded-full bg-zinc-100">
              <img
                src={shopLogo && !imgFailed ? shopLogo : "/images/services/wash-fold.jpg"}
                alt={shopName || "Partner"}
                className="size-full object-cover"
                onError={() => {
                  if (!imgFailed) setImgFailed(true);
                }}
              />
            </div>
            <span className="max-w-[80px] truncate font-bold text-zinc-900">
              {displayName}
            </span>
            <ChevronDown
              className={`size-3 text-zinc-400 transition-transform duration-200 ${dropdownOpen ? "rotate-180" : ""
                }`}
            />
          </button>

          {/* Profile Dropdown Menu */}
          {dropdownOpen && (
            <div className="absolute right-0 top-full mt-1.5 w-60 rounded-2xl border border-zinc-200 bg-white p-1.5 shadow-xl z-50 animate-in fade-in duration-100">
              <div className="px-3 py-2 border-b border-zinc-100">
                <p className="text-xs font-black text-zinc-900 truncate">
                  {shopName || "Partner Store"}
                </p>
                <p className="text-[10px] font-semibold text-zinc-500">
                  {t("QuickPress Partner Outlet", "QuickPress Partner Outlet")}
                </p>
              </div>

              <div className="py-1 space-y-0.5 text-xs">
                <Link
                  to={partnerRoutes.shop}
                  onClick={() => setDropdownOpen(false)}
                  className="flex items-center gap-2.5 rounded-xl px-3 py-2 font-semibold text-zinc-700 hover:bg-zinc-50 hover:text-zinc-950 transition-colors"
                >
                  <Store className="size-4 text-zinc-500" />
                  <span>{t("Outlet info", "Outlet Info")}</span>
                </Link>

                <Link
                  to={partnerRoutes.services}
                  onClick={() => setDropdownOpen(false)}
                  className="flex items-center gap-2.5 rounded-xl px-3 py-2 font-semibold text-zinc-700 hover:bg-zinc-50 hover:text-zinc-950 transition-colors"
                >
                  <Sparkles className="size-4 text-zinc-500" />
                  <span>{t("Menu & Rate Card", "Menu & Rate Card")}</span>
                </Link>

                <Link
                  to={partnerRoutes.settings}
                  onClick={() => setDropdownOpen(false)}
                  className="flex items-center gap-2.5 rounded-xl px-3 py-2 font-semibold text-zinc-700 hover:bg-zinc-50 hover:text-zinc-950 transition-colors"
                >
                  <Settings2 className="size-4 text-zinc-500" />
                  <span>{t("Store Settings", "Store Settings")}</span>
                </Link>

                <Link
                  to={partnerRoutes.reviews}
                  onClick={() => setDropdownOpen(false)}
                  className="flex items-center gap-2.5 rounded-xl px-3 py-2 font-semibold text-zinc-700 hover:bg-zinc-50 hover:text-zinc-950 transition-colors"
                >
                  <Star className="size-4 fill-amber-400 text-amber-500" />
                  <span>{t("Customer Reviews", "Customer Reviews")}</span>
                </Link>

                <Link
                  to={partnerRoutes.help}
                  onClick={() => setDropdownOpen(false)}
                  className="flex items-center gap-2.5 rounded-xl px-3 py-2 font-semibold text-zinc-700 hover:bg-zinc-50 hover:text-zinc-950 transition-colors"
                >
                  <HelpCircle className="size-4 text-zinc-500" />
                  <span>{t("Help Centre & Tickets", "Help Centre & Tickets")}</span>
                </Link>

                <button
                  type="button"
                  onClick={() => {
                    setDropdownOpen(false);
                    if (
                      typeof window !== "undefined" &&
                      window.location.pathname !== partnerRoutes.dashboard &&
                      window.location.pathname !== "/"
                    ) {
                      window.sessionStorage.setItem(PARTNER_TUTORIAL_LAUNCH_KEY, "spotlight");
                      navigate({ to: partnerRoutes.dashboard });
                    } else {
                      dispatchPartnerTutorial("spotlight");
                    }
                  }}
                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 font-semibold text-[#048A4C] hover:bg-[#ECFDF3] transition-colors cursor-pointer text-left"
                >
                  <BookOpen className="size-4 text-[#05AC5F]" />
                  <span>{t("Store Guide (5 Steps)", "Store Guide (5 Steps)")}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setDropdownOpen(false);
                    navigate({ to: partnerRoutes.settings });
                  }}
                  className="flex w-full items-center justify-between rounded-xl px-3 py-2 font-semibold text-zinc-700 hover:bg-zinc-50 hover:text-zinc-950 transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2.5">
                    <Globe className="size-4 text-zinc-500" />
                    <span>{t("Language", "Language")}</span>
                  </div>
                  <span className="uppercase text-[10px] font-black bg-zinc-100 px-1.5 py-0.5 rounded text-zinc-600">
                    {language}
                  </span>
                </button>
              </div>

              {onLogout && (
                <div className="pt-1 border-t border-zinc-100">
                  <button
                    type="button"
                    onClick={() => {
                      setDropdownOpen(false);
                      onLogout();
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-bold text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                  >
                    <LogOut className="size-4 text-rose-600" />
                    <span>Sign Out</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

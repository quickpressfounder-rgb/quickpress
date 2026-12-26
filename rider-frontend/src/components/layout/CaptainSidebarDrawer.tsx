import React, { useState, useEffect } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  ArrowRight,
  Award,
  BarChart3,
  Bike,
  CheckCircle2,
  ChevronRight,
  Gift,
  HelpCircle,
  History,
  Layers,
  LogOut,
  MapPin,
  ShieldCheck,
  TrendingUp,
  Volume2,
  X,
  Zap,
} from "lucide-react";
import { useLanguage } from "../../lib/i18n";
import { toast } from "sonner";
import { useRiderContext } from "../../context/RiderContext";
import { triggerHaptic, testCaptainAlertSound } from "../../lib/captain-audio";
import { CaptainGuidelinesModal } from "../support/CaptainGuidelinesModal";
import { CaptainReferralModal } from "./CaptainReferralModal";

import { formatCaptainId } from "../../lib/format-ids";
import { resolveRiderPhotoUrl } from "../../api/rider/rider-profile-api";

interface CaptainSidebarDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  captainName?: string;
  captainId?: string;
  captainPhoto?: string;
  rating?: number;
  onLogout?: () => void;
  onOpenLanguage?: () => void;
  onOpenOnboarding?: () => void;
}

export const CaptainSidebarDrawer: React.FC<CaptainSidebarDrawerProps> = ({
  isOpen,
  onClose,
  captainName = "Captain",
  captainId = "",
  captainPhoto,
  rating,
  onLogout,
  onOpenLanguage,
  onOpenOnboarding,
}) => {
  const navigate = useNavigate();
  const { signOut, session } = useRiderContext();
  const { t, selectedLanguageObj } = useLanguage();

  const [showGuidelinesModal, setShowGuidelinesModal] = useState(false);
  const [showReferralModal, setShowReferralModal] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  const [photoOverride, setPhotoOverride] = useState("");

  useEffect(() => {
    const onPhotoUpdated = (e: Event) => {
      const next = resolveRiderPhotoUrl((e as CustomEvent)?.detail?.url);
      if (next) {
        setPhotoOverride(next);
        setImgFailed(false);
      }
    };
    window.addEventListener("qp:rider_photo_updated", onPhotoUpdated);
    return () => window.removeEventListener("qp:rider_photo_updated", onPhotoUpdated);
  }, []);

  const effectivePhoto = resolveRiderPhotoUrl(
    photoOverride ||
      captainPhoto ||
      (typeof window !== "undefined" ? window.localStorage.getItem("qp_rider_profile_photo") : "")
  );

  if (!isOpen) return null;

  const handleLogoutAction = () => {
    triggerHaptic();
    onClose();
    if (onLogout) {
      onLogout();
    } else {
      signOut();
      toast.success(t("Logged out successfully. See you soon, Captain!"));
      navigate({ to: "/auth", replace: true });
    }
  };

  const handleOpenProfile = () => {
    onClose();
    navigate({ to: "/profile" });
  };



  return (
    <>
      <div
        onClick={onClose}
        className="fixed inset-0 z-50 flex justify-start bg-black/60 backdrop-blur-xs select-none animate-in fade-in duration-200"
      >
        {/* Drawer Container (Clean White Minimalist Theme) */}
        <div
          onClick={(e) => e.stopPropagation()}
          className="relative flex flex-col w-[86vw] max-w-[340px] h-[100dvh] bg-[#F8F9FA] text-slate-900 shadow-2xl rounded-r-3xl border-r border-slate-200/90 overflow-hidden animate-in slide-in-from-left duration-300"
        >
          {/* 1. Header with Close Button & Profile Badge (Fixed with Safe Area Padding) */}
          <div
            className="px-4 pb-3.5 bg-white border-b border-slate-200/80 shadow-2xs shrink-0"
            style={{
              paddingTop: "max(env(safe-area-inset-top, 0px) + 12px, 22px)",
            }}
          >
            <div className="flex items-center justify-between pb-3">
              <div className="flex items-center gap-2">
                <img
                  src="/quickpress-brand-logo-transparent.png"
                  alt="QuickPress"
                  className="h-6 w-auto object-contain"
                />
                <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 tracking-wider uppercase">
                  {session?.riderType === "partner_own_fleet" || session?.isOwnFleetStaff
                    ? t("Store Staff")
                    : t("Captain")}
                </span>
              </div>

              <button
                type="button"
                onClick={() => {
                  triggerHaptic(15);
                  onClose();
                }}
                className="flex items-center justify-center w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 hover:text-slate-950 active:scale-90 transition-all cursor-pointer"
                aria-label={t("Close Drawer")}
              >
                <X className="w-4 h-4 stroke-[2.5]" />
              </button>
            </div>

            {/* Profile Card (Clean White Theme) */}
            <button
              type="button"
              onClick={handleOpenProfile}
              className="w-full flex items-center justify-between p-3.5 bg-white hover:bg-slate-50 border border-slate-200/90 rounded-2xl text-left active:scale-98 transition-all shadow-2xs cursor-pointer"
            >
              <div className="flex items-center gap-3">
                {effectivePhoto && !imgFailed ? (
                  <img
                    src={effectivePhoto}
                    alt={captainName}
                    onError={() => setImgFailed(true)}
                    className="w-12 h-12 rounded-full object-cover border-2 border-[#05AC5F] shadow-xs shrink-0"
                  />
                ) : (
                  <div className="flex items-center justify-center w-12 h-12 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 font-black text-lg shadow-xs shrink-0">
                    {captainName.slice(0, 1).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <h3 className="text-sm font-extrabold text-zinc-950 leading-tight truncate">
                      {captainName === "Captain" ? t("Captain") : captainName || t("Captain")}
                    </h3>
                    {session?.isVerified && (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    )}
                  </div>
                  {session?.employerPartnerName ? (
                    <p className="text-[11px] font-semibold text-emerald-700 truncate mt-0.5">
                      {session.employerPartnerName}
                    </p>
                  ) : null}
                  {captainId && formatCaptainId(captainId) ? (
                    <p className="text-[11px] font-semibold text-zinc-500 mt-0.5 font-mono tabular-nums">
                      {formatCaptainId(captainId)}{rating && rating > 0 ? ` · ★ ${rating.toFixed(1)}` : ""}
                    </p>
                  ) : null}
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
            </button>
          </div>

          {/* 2. Scrollable Middle Body (Grouped Wallet-Themed Cards) */}
          <div className="flex-1 overflow-y-auto overscroll-contain p-3.5 space-y-3.5">
            {/* Group 1: Earnings & Performance */}
            <div className="bg-white rounded-2xl border border-zinc-200/90 shadow-2xs overflow-hidden">
              <div className="px-3.5 pt-2.5 pb-1">
                <span className="text-[10px] font-black text-zinc-400 uppercase tracking-wider">
                  {t("Operational Dashboard")}
                </span>
              </div>

              {[
                {
                  icon: BarChart3,
                  iconBg: "bg-emerald-50 text-emerald-700 border-emerald-200",
                  title: t("Performance & Analytics"),
                  sub: t("Live trips, KM, ratings & earnings summary"),
                  onClick: () => {
                    triggerHaptic(15);
                    onClose();
                    navigate({ to: "/analytics" });
                  },
                },
                {
                  icon: History,
                  iconBg: "bg-blue-50 text-blue-700 border-blue-200",
                  title: t("history.title", "Order & Trip History"),
                  sub: t("history.summary", "Completed delivery receipts & summary"),
                  onClick: () => {
                    triggerHaptic(15);
                    onClose();
                    navigate({ to: "/history" });
                  },
                },
                ...(session?.riderType === "partner_own_fleet" || session?.isOwnFleetStaff
                  ? []
                  : [
                      {
                        icon: Award,
                        iconBg: "bg-amber-50 text-amber-700 border-amber-200",
                        title: t("leaderboard.title", "City Leaderboard"),
                        sub: t("Rank #1 wins ₹500 Weekly Prize Pool"),
                        onClick: () => {
                          triggerHaptic(15);
                          onClose();
                          navigate({ to: "/leaderboard" });
                        },
                      },
                      {
                        icon: TrendingUp,
                        iconBg: "bg-purple-50 text-purple-700 border-purple-200",
                        title: t("incentives.title", "Incentives & Targets"),
                        sub: t("Daily milestone bonus tracker & quests"),
                        onClick: () => {
                          triggerHaptic(15);
                          onClose();
                          navigate({ to: "/incentives" });
                        },
                      },
                      {
                        icon: Gift,
                        iconBg: "bg-zinc-100 text-zinc-900 border-zinc-200",
                        title: t("Refer & Earn"),
                        sub: t("Invite delivery captains & earn on completed trips"),
                        onClick: () => {
                          triggerHaptic(15);
                          setShowReferralModal(true);
                        },
                      },
                    ]),
              ].map((item, idx) => {
                const Icon = item.icon;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={item.onClick}
                    className={`w-full flex items-center justify-between p-3 hover:bg-zinc-50 text-left active:scale-98 transition-all cursor-pointer ${
                      idx !== 0 ? "border-t border-zinc-100" : ""
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <div
                        className={`flex items-center justify-center w-8 h-8 rounded-xl border shrink-0 ${item.iconBg}`}
                      >
                        <Icon className="w-4 h-4" />
                      </div>
                      <div>
                        <h4 className="text-xs font-black text-zinc-950 leading-tight">
                          {item.title}
                        </h4>
                        <p className="text-[10px] text-zinc-500 font-medium line-clamp-1">
                          {item.sub}
                        </p>
                      </div>
                    </div>
                    <ChevronRight className="w-3.5 h-3.5 text-zinc-300 shrink-0" />
                  </button>
                );
              })}
            </div>

            {/* Group 2: Safety & Support */}
            <div className="bg-white rounded-2xl border border-zinc-200/90 shadow-2xs overflow-hidden">
              <div className="px-3.5 pt-2.5 pb-1">
                <span className="text-[10px] font-black text-zinc-400 uppercase tracking-wider">
                  {t("Support & Standards")}
                </span>
              </div>

              {[
                {
                  icon: ShieldCheck,
                  iconBg: "bg-teal-50 text-teal-700 border-teal-200",
                  title: t("profile.guidelines", "Captain Guidelines & SOP"),
                  sub: t("Zero commission rules & service quality"),
                  onClick: () => {
                    triggerHaptic(15);
                    onClose();
                    navigate({ to: "/guidelines" });
                  },
                },
                {
                  icon: HelpCircle,
                  iconBg: "bg-rose-50 text-rose-700 border-rose-200",
                  title: t("profile.support", "24/7 Captain Support & SOS"),
                  sub: t("Direct helpline assistance & emergency SOS"),
                  onClick: () => {
                    triggerHaptic(15);
                    onClose();
                    navigate({ to: "/help" });
                  },
                },
              ].map((item, idx) => {
                const Icon = item.icon;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={item.onClick}
                    className={`w-full flex items-center justify-between p-3 hover:bg-zinc-50 text-left active:scale-98 transition-all cursor-pointer ${
                      idx !== 0 ? "border-t border-zinc-100" : ""
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <div
                        className={`flex items-center justify-center w-8 h-8 rounded-xl border shrink-0 ${item.iconBg}`}
                      >
                        <Icon className="w-4 h-4" />
                      </div>
                      <div>
                        <h4 className="text-xs font-black text-zinc-950 leading-tight">
                          {item.title}
                        </h4>
                        <p className="text-[10px] text-zinc-500 font-medium line-clamp-1">
                          {item.sub}
                        </p>
                      </div>
                    </div>
                    <ChevronRight className="w-3.5 h-3.5 text-zinc-300 shrink-0" />
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3. Language Switcher & Logout Footer (Fixed with Safe Area Bottom Padding) */}
          <div
            className="shrink-0 border-t border-zinc-200/90 bg-white shadow-xs space-y-2 p-3.5"
            style={{
              paddingBottom: "max(env(safe-area-inset-bottom, 0px) + 14px, 22px)",
            }}
          >
            {onOpenLanguage && (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(15);
                  onOpenLanguage();
                }}
                className="w-full flex items-center justify-between p-2.5 bg-[#F8F9FA] hover:bg-zinc-100 border border-zinc-200/90 rounded-xl text-xs font-bold text-zinc-800 shadow-2xs active:scale-98 transition-all cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <span>{t("common.language", "Language")} ({selectedLanguageObj.nativeName})</span>
                </span>
                <span className="text-[11px] font-black text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                  {t("common.change", "Change")}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={handleLogoutAction}
              className="w-full flex items-center justify-center gap-2 py-2.5 text-xs font-bold text-red-600 hover:bg-red-50 rounded-xl transition-colors active:scale-98 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>{t("profile.logout", "Logout Captain Account")}</span>
            </button>
          </div>
        </div>

        {/* Backdrop tap to close */}
        <div className="flex-1" onClick={onClose} />
      </div>



      {/* Guidelines & SOP Modal */}
      <CaptainGuidelinesModal
        isOpen={showGuidelinesModal}
        onClose={() => setShowGuidelinesModal(false)}
      />

      {/* Captain Refer & Earn Modal */}
      <CaptainReferralModal
        isOpen={showReferralModal}
        onClose={() => setShowReferralModal(false)}
      />
    </>
  );
};

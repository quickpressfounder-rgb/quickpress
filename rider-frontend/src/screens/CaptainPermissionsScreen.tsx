import { useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  BatteryCharging,
  BellRing,
  Camera,
  Check,
  Layers,
  Navigation,
  Settings,
  Zap,
} from "lucide-react";
import { useEffect, useState, useCallback } from "react";
import { toast } from "sonner";

import {
  areAllCaptainPermissionsGranted,
  areNotificationsEnabled,
  canDrawOverlays,
  canUseFullScreenIntent,
  isBackgroundLocationGranted,
  isBatteryOptimizationIgnored,
  isCameraGranted,
  isLocationGranted,
  isNativeAndroidApp,
  openAppSettings,
  openNotificationSettings,
  requestAllCaptainPermissions,
  requestBackgroundLocationPermission,
  requestCameraPermission,
  requestFullScreenIntentPermission,
  requestIgnoreBatteryOptimization,
  requestOverlayPermission,
  setCaptainPermissionsCompleted,
} from "../lib/captain-device-opt";
import { readSession } from "../api/core/session-store";
import { isRiderApproved, isRiderOnboarded } from "../lib/auth-guard";
import { triggerHaptic } from "../lib/captain-audio";
import { useLanguage } from "../lib/i18n";

export function CaptainPermissionsScreen() {
  const navigate = useNavigate();
  const { t } = useLanguage();
  const isNative = typeof window !== "undefined" && isNativeAndroidApp();

  const [bgLocationGranted, setBgLocationGranted] = useState(false);
  const [batteryIgnored, setBatteryIgnored] = useState(() => !isNative);
  const [overlaysAllowed, setOverlaysAllowed] = useState(() => !isNative);
  const [notificationsAllowed, setNotificationsAllowed] = useState(false);
  const [cameraAllowed, setCameraAllowed] = useState(false);
  const [showSuccessModal, setShowSuccessModal] = useState(false);

  const resolveDestination = useCallback((): string => {
    if (typeof window !== "undefined") {
      const nextParam = new URLSearchParams(window.location.search).get("next");
      if (nextParam && nextParam.startsWith("/") && nextParam !== "/permissions") {
        return nextParam;
      }
    }
    const sess = readSession("rider") || readSession();
    if (!isRiderOnboarded(sess)) return "/registration";
    if (!isRiderApproved(sess)) return "/verification";
    return "/dashboard";
  }, []);

  const refreshPermissions = useCallback(() => {
    const bgLoc = isBackgroundLocationGranted() || isLocationGranted();
    const battery = isBatteryOptimizationIgnored();
    const overlays = canDrawOverlays() && canUseFullScreenIntent();
    const notifs = areNotificationsEnabled() && (!isNative || canUseFullScreenIntent());
    const cam = isCameraGranted();

    setBgLocationGranted(bgLoc);
    setBatteryIgnored(battery);
    setOverlaysAllowed(overlays);
    setNotificationsAllowed(notifs);
    setCameraAllowed(cam);

    if (typeof navigator !== "undefined" && navigator.permissions?.query) {
      if (!bgLoc) {
        navigator.permissions
          .query({ name: "geolocation" as any })
          .then((res) => {
            if (res.state === "granted") setBgLocationGranted(true);
          })
          .catch(() => {});
      }
      if (!notifs) {
        navigator.permissions
          .query({ name: "notifications" as any })
          .then((res) => {
            if (res.state === "granted") setNotificationsAllowed(true);
          })
          .catch(() => {});
      }
      if (!cam) {
        navigator.permissions
          .query({ name: "camera" as any })
          .then((res) => {
            if (res.state === "granted") setCameraAllowed(true);
          })
          .catch(() => {});
      }
    }
  }, [isNative]);

  // Live polling every 800ms + focus/visibility/resume listeners
  useEffect(() => {
    refreshPermissions();

    const handleActive = () => {
      refreshPermissions();
    };

    window.addEventListener("focus", handleActive);
    document.addEventListener("visibilitychange", handleActive);
    document.addEventListener("resume", handleActive);

    const interval = setInterval(refreshPermissions, 800);

    return () => {
      window.removeEventListener("focus", handleActive);
      document.removeEventListener("visibilitychange", handleActive);
      document.removeEventListener("resume", handleActive);
      clearInterval(interval);
    };
  }, [refreshPermissions]);

  const totalSteps = isNative ? 5 : 1;
  const grantedCount = isNative
    ? [
        batteryIgnored,
        overlaysAllowed,
        bgLocationGranted,
        notificationsAllowed,
        cameraAllowed,
      ].filter(Boolean).length
    : [notificationsAllowed].filter(Boolean).length;

  const allGranted = isNative ? grantedCount === 5 : notificationsAllowed;
  const progressPercent = Math.round((grantedCount / totalSteps) * 100);

  const handleGrantAll = () => {
    triggerHaptic(40);
    if (isNative) {
      requestAllCaptainPermissions();
      requestIgnoreBatteryOptimization();
      requestOverlayPermission();
      requestBackgroundLocationPermission();
    }
    openNotificationSettings();
    setTimeout(refreshPermissions, 900);
  };

  const handleContinue = () => {
    if (!allGranted || !areAllCaptainPermissionsGranted()) {
      toast.info(t("Onboarding aur duty shuru karne ke liye notifications aur alert permissions allow karein"));
      return;
    }
    triggerHaptic([50, 50, 100]);
    setCaptainPermissionsCompleted();
    import("@/api/core/firebase-messaging")
      .then((m) => m.requestPushNotificationPermission())
      .catch(() => {});

    setShowSuccessModal(true);
    const nextDest = resolveDestination();
    setTimeout(() => {
      navigate({ to: nextDest as any, replace: true });
    }, 900);
  };

  return (
    <div className="min-h-screen bg-[#F8F9FA] pb-44 text-slate-900 select-none font-sans">
      {/* 1. Clean Top App Header (Notch Safe, Never clips on scroll) */}
      <header
        className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200/80 px-4 pb-3 shadow-2xs"
        style={{ paddingTop: "max(calc(env(safe-area-inset-top, 0px) + 12px), 48px)" }}
      >
        <div className="mx-auto max-w-lg flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                if (allGranted) {
                  navigate({ to: resolveDestination() as any, replace: true });
                } else {
                  toast.info(t("Onboarding aur duty shuru karne ke liye permissions allow karein"));
                }
              }}
              className="flex size-9 items-center justify-center rounded-xl bg-slate-100 text-slate-800 hover:bg-slate-200 active:scale-95 transition cursor-pointer"
              aria-label={t("Back")}
            >
              <ArrowLeft className="size-5 stroke-[2.2]" />
            </button>
            <div>
              <h1 className="text-base font-black tracking-tight text-slate-950 leading-tight">
                {t("Duty Permissions")}
              </h1>
              <p className="text-[11px] font-medium text-slate-500">
                {t("QuickPress Captain Device Setup")}
              </p>
            </div>
          </div>

          {/* Direct Allow All + Settings */}
          <div className="flex items-center gap-1.5">
            {!allGranted && (
              <button
                type="button"
                onClick={handleGrantAll}
                className="flex items-center gap-1 rounded-full bg-slate-950 px-3 py-1.5 text-xs font-extrabold text-white active:scale-95 transition cursor-pointer"
              >
                <Zap className="size-3.5" />
                <span>{t("Allow All")}</span>
              </button>
            )}
            {isNative ? (
              <button
                type="button"
                onClick={openAppSettings}
                className="flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-800 hover:bg-slate-50 active:scale-95 transition shadow-2xs cursor-pointer"
                title={t("Open Phone Settings")}
              >
                <Settings className="size-3.5 text-slate-600" />
                <span>{t("Settings")}</span>
              </button>
            ) : null}
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="mx-auto max-w-lg px-4 pt-4 space-y-3">
        {/* 2. Phone Readiness Score Card */}
        <div className="bg-[#E8F0FE] rounded-3xl p-4 border border-[#D2E3FC] space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-extrabold text-blue-950">{t("Phone Readiness Score")}</span>
            <span className="font-extrabold text-slate-950 tabular-nums">
              {t("{granted} / {total} Granted ({pct}%)", {
                granted: grantedCount,
                total: totalSteps,
                pct: progressPercent,
              })}
            </span>
          </div>
          <div className="w-full h-2.5 bg-white border border-[#D2E3FC] rounded-full overflow-hidden">
            <div
              className="h-full rounded-full transition-all duration-500 bg-emerald-600"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
          <p className="text-[11px] text-blue-950/75 font-medium">
            {t("Allow all 5 permissions to complete device setup and go online cleanly.")}
          </p>
        </div>

        {/* 4. Permissions List (Clean White Cards with 1-Tap Allow) */}
        <div className="space-y-2.5">
          {isNative ? (
            <>
          {/* Permission 1: Battery Usage */}
          <div className="rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-2xs flex items-center justify-between gap-3 transition-all">
            <div className="flex items-center gap-3 min-w-0">
              <div
                className={`flex size-11 shrink-0 items-center justify-center rounded-2xl transition-colors ${
                  batteryIgnored
                    ? "bg-emerald-50 text-emerald-700"
                    : "bg-slate-100 text-slate-900"
                }`}
              >
                <BatteryCharging className="size-5.5 stroke-[2.2]" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-black text-slate-950 truncate">
                  {t("Battery Optimization (No Sleep)")}
                </h3>
                <p className="text-xs text-slate-500 font-medium leading-snug mt-0.5">
                  {t("App background me bina freeze hue chalta rahe")}
                </p>
              </div>
            </div>

            <div className="shrink-0">
              {batteryIgnored ? (
                <div className="px-3 py-1 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200/80 text-xs font-extrabold">
                  <span>{t("Allowed")}</span>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(20);
                    requestIgnoreBatteryOptimization();
                    setTimeout(refreshPermissions, 1000);
                  }}
                  className="rounded-full bg-slate-950 hover:bg-slate-800 text-white font-bold text-xs px-4 py-1.5 shadow-xs transition-all active:scale-95 cursor-pointer"
                >
                  {t("Allow")}
                </button>
              )}
            </div>
          </div>

          {/* Permission 2: Display Over Other Apps */}
          <div className="rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-2xs flex items-center justify-between gap-3 transition-all">
            <div className="flex items-center gap-3 min-w-0">
              <div
                className={`flex size-11 shrink-0 items-center justify-center rounded-2xl transition-colors ${
                  overlaysAllowed
                    ? "bg-emerald-50 text-emerald-700"
                    : "bg-slate-100 text-slate-900"
                }`}
              >
                <Layers className="size-5.5 stroke-[2.2]" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-black text-slate-950 truncate">
                  {t("Display Over Other Apps")}
                </h3>
                <p className="text-xs text-slate-500 font-medium leading-snug mt-0.5">
                  {t("Google Maps ke upar floating alert aur order popup ke liye")}
                </p>
              </div>
            </div>

            <div className="shrink-0">
              {overlaysAllowed ? (
                <div className="px-3 py-1 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200/80 text-xs font-extrabold">
                  <span>{t("Allowed")}</span>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(20);
                    if (!canDrawOverlays()) {
                      requestOverlayPermission();
                    } else if (!canUseFullScreenIntent()) {
                      requestFullScreenIntentPermission();
                    } else {
                      requestOverlayPermission();
                    }
                    setTimeout(refreshPermissions, 1000);
                  }}
                  className="rounded-full bg-slate-950 hover:bg-slate-800 text-white font-bold text-xs px-4 py-1.5 shadow-xs transition-all active:scale-95 cursor-pointer"
                >
                  {t("Allow")}
                </button>
              )}
            </div>
          </div>
            </>
          ) : null}

          {/* Permission 3: Background Location (GPS) */}
          <div className="rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-2xs flex items-center justify-between gap-3 transition-all">
            <div className="flex items-center gap-3 min-w-0">
              <div
                className={`flex size-11 shrink-0 items-center justify-center rounded-2xl transition-colors ${
                  bgLocationGranted
                    ? "bg-emerald-50 text-emerald-700"
                    : "bg-slate-100 text-slate-900"
                }`}
              >
                <Navigation className="size-5.5 stroke-[2.2]" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-black text-slate-950 truncate">
                  {t("Location Access (GPS)")}
                </h3>
                <p className="text-xs text-slate-500 font-medium leading-snug mt-0.5">
                  {t("Nearest orders assign karne aur live tracking ke liye")}
                </p>
              </div>
            </div>

            <div className="shrink-0">
              {bgLocationGranted ? (
                <div className="px-3 py-1 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200/80 text-xs font-extrabold">
                  <span>{t("Allowed")}</span>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(20);
                    requestBackgroundLocationPermission();
                    setTimeout(refreshPermissions, 1000);
                  }}
                  className="rounded-full bg-slate-950 hover:bg-slate-800 text-white font-bold text-xs px-4 py-1.5 shadow-xs transition-all active:scale-95 cursor-pointer"
                >
                  {t("Allow")}
                </button>
              )}
            </div>
          </div>

          {/* Permission 4: Order Alerts & Siren (Notifications) */}
          <div className="rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-2xs flex items-center justify-between gap-3 transition-all">
            <div className="flex items-center gap-3 min-w-0">
              <div
                className={`flex size-11 shrink-0 items-center justify-center rounded-2xl transition-colors ${
                  notificationsAllowed
                    ? "bg-emerald-50 text-emerald-700"
                    : "bg-slate-100 text-slate-900"
                }`}
              >
                <BellRing className="size-5.5 stroke-[2.2]" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-black text-slate-950 truncate">
                  {t("Order Alerts & Loud Siren")}
                </h3>
                <p className="text-xs text-slate-500 font-medium leading-snug mt-0.5">
                  {t("Naye trip offers par loud siren ringtone aur vibration ke liye")}
                </p>
              </div>
            </div>

            <div className="shrink-0">
              {notificationsAllowed ? (
                <div className="px-3 py-1 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200/80 text-xs font-extrabold">
                  <span>{t("Allowed")}</span>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(20);
                    openNotificationSettings();
                    setTimeout(refreshPermissions, 1000);
                  }}
                  className="rounded-full bg-slate-950 hover:bg-slate-800 text-white font-bold text-xs px-4 py-1.5 shadow-xs transition-all active:scale-95 cursor-pointer"
                >
                  {t("Allow")}
                </button>
              )}
            </div>
          </div>

          {/* Permission 5: Camera Access */}
          <div className="rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-2xs flex items-center justify-between gap-3 transition-all">
            <div className="flex items-center gap-3 min-w-0">
              <div
                className={`flex size-11 shrink-0 items-center justify-center rounded-2xl transition-colors ${
                  cameraAllowed
                    ? "bg-emerald-50 text-emerald-700"
                    : "bg-slate-100 text-slate-900"
                }`}
              >
                <Camera className="size-5.5 stroke-[2.2]" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-black text-slate-950 truncate">
                  {t("Camera Access")}
                </h3>
                <p className="text-xs text-slate-500 font-medium leading-snug mt-0.5">
                  {t("Pickup par kapdo ki photo aur delivery proof verification ke liye")}
                </p>
              </div>
            </div>

            <div className="shrink-0">
              {cameraAllowed ? (
                <div className="px-3 py-1 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200/80 text-xs font-extrabold">
                  <span>{t("Allowed")}</span>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(20);
                    requestCameraPermission();
                    setTimeout(refreshPermissions, 1000);
                  }}
                  className="rounded-full bg-slate-950 hover:bg-slate-800 text-white font-bold text-xs px-4 py-1.5 shadow-xs transition-all active:scale-95 cursor-pointer"
                >
                  {t("Allow")}
                </button>
              )}
            </div>
          </div>
        </div>
      </main>

      {/* 7. Sticky Bottom Action Bar: Shows ONLY "Finish" once all 5 granted */}
      <div
        className="fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200/90 px-4 pt-3 shadow-lg"
        style={{ paddingBottom: "max(calc(env(safe-area-inset-bottom, 0px) + 12px), 16px)" }}
      >
        <div className="mx-auto max-w-lg">
          <button
            type="button"
            onClick={allGranted ? handleContinue : handleGrantAll}
            className={`w-full h-12 flex items-center justify-center rounded-2xl text-sm font-extrabold transition-all active:scale-98 cursor-pointer shadow-xs ${
              allGranted
                ? "bg-[#FFC107] hover:bg-[#FBBF24] text-slate-950"
                : "bg-slate-200 text-slate-700 hover:bg-slate-300"
            }`}
          >
            {allGranted
              ? t("Finish")
              : isNative
                ? t("Allow all 5 permissions ({granted}/5)", { granted: grantedCount })
                : t("Allow Notification Alerts to Continue")}
          </button>
        </div>
      </div>

      {/* 8. App Permissions Given Success Modal */}
      {showSuccessModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="w-full max-w-xs bg-white rounded-3xl p-6 shadow-2xl text-center space-y-3 animate-in zoom-in-95 duration-200 border border-slate-200/80">
            <div className="size-16 rounded-full bg-emerald-600 text-white flex items-center justify-center mx-auto shadow-lg shadow-emerald-600/30">
              <Check className="size-8 stroke-[3.5]" />
            </div>
            <h3 className="text-base font-black text-slate-950">
              {t("Permissions Granted!")}
            </h3>
            <p className="text-xs text-slate-500 font-medium">
              {t("Captain phone is now 100% ready for orders!")}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

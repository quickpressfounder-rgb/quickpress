import { useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  ArrowRight,
  BatteryCharging,
  BellRing,
  Camera,
  Check,
  Layers,
  MapPin,
  Smartphone,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import {
  areAllMerchantPermissionsGranted,
  areNotificationsEnabled,
  canDrawOverlays,
  canUseFullScreenIntent,
  isBatteryOptimizationIgnored,
  isCameraGranted,
  isLocationGranted,
  isNativeAndroidApp,
  openAppSettings,
  openNotificationSettings,
  requestAllPermissions,
  requestCameraPermission,
  requestFullScreenIntentPermission,
  requestIgnoreBatteryOptimization,
  requestLocationPermission,
  requestOverlayPermission,
  setPermissionsOnboardingCompleted,
} from "../lib/merchant-device-opt";
import {
  isPartnerApproved,
  isPartnerOnboarded,
} from "../lib/auth-guard";
import { readSession } from "../api/core/session-store";
import {
  startPartnerOrderAlertRing,
  stopPartnerOrderAlertRing,
} from "../lib/partner-order-alert-sound";
import { useLanguage } from "../lib/i18n";
import { partnerRoutes } from "../navigation/partner-routes";

export function MerchantPermissionsScreen() {
  const navigate = useNavigate();
  const { t } = useLanguage();
  const isNative = typeof window !== "undefined" && isNativeAndroidApp();

  const [batteryIgnored, setBatteryIgnored] = useState(() =>
    typeof window !== "undefined" ? isBatteryOptimizationIgnored() : false
  );
  const [notificationsAllowed, setNotificationsAllowed] = useState(() =>
    typeof window !== "undefined" ? areNotificationsEnabled() : false
  );
  const [overlaysAllowed, setOverlaysAllowed] = useState(() =>
    typeof window !== "undefined" ? canDrawOverlays() : false
  );
  const [fsiAllowed, setFsiAllowed] = useState(() =>
    typeof window !== "undefined" ? canUseFullScreenIntent() : true
  );
  const [locationAllowed, setLocationAllowed] = useState(() =>
    typeof window !== "undefined" ? isLocationGranted() : false
  );
  const [cameraAllowed, setCameraAllowed] = useState(() =>
    typeof window !== "undefined" ? isCameraGranted() : false
  );

  const [isTestingSound, setIsTestingSound] = useState(false);

  const resolveDestination = (): string => {
    if (typeof window !== "undefined") {
      const nextParam = new URLSearchParams(window.location.search).get("next");
      if (nextParam && nextParam.startsWith("/")) {
        return nextParam;
      }
    }
    const sess = readSession("partner");
    if (!isPartnerOnboarded(sess)) return partnerRoutes.registration;
    if (!isPartnerApproved(sess)) return partnerRoutes.registrationSubmitted;
    return partnerRoutes.orders;
  };

  // Sync actual live OS / Browser permission states cleanly without optimistic localStorage bypasses
  const syncWithDevice = () => {
    setBatteryIgnored(isBatteryOptimizationIgnored());
    setNotificationsAllowed(areNotificationsEnabled());
    setOverlaysAllowed(canDrawOverlays());
    setFsiAllowed(canUseFullScreenIntent());
    setLocationAllowed(isLocationGranted());
    setCameraAllowed(isCameraGranted());
  };

  useEffect(() => {
    syncWithDevice();
    const handleFocus = () => syncWithDevice();
    const poll = window.setInterval(syncWithDevice, 900);
    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleFocus);
    return () => {
      window.clearInterval(poll);
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleFocus);
    };
  }, []);

  const requiredGranted = isNative
    ? batteryIgnored &&
      notificationsAllowed &&
      overlaysAllowed &&
      fsiAllowed &&
      locationAllowed &&
      cameraAllowed
    : notificationsAllowed;

  // Auto-redirect only when REAL required OS/Browser permissions are confirmed
  useEffect(() => {
    const isManualManage =
      typeof window !== "undefined" &&
      window.location.search.includes("manage=true");
    if (!isManualManage && requiredGranted && areAllMerchantPermissionsGranted()) {
      setPermissionsOnboardingCompleted();
      import("@/api/core/firebase-messaging")
        .then((m) => m.requestPushNotificationPermission())
        .catch(() => {});
      navigate({ to: resolveDestination() as any, replace: true });
    }
  }, [requiredGranted, navigate]);

  const handleAllowBattery = () => {
    toast.info(t("Allow unrestricted battery usage in Android settings", "Allow unrestricted battery usage in Android settings"));
    try {
      requestIgnoreBatteryOptimization();
    } catch {}
    setTimeout(syncWithDevice, 600);
  };

  const handleAllowNotifications = () => {
    if (typeof window !== "undefined" && "Notification" in window && !isNative) {
      void Notification.requestPermission().then((perm) => {
        syncWithDevice();
        if (perm === "granted") {
          import("@/api/core/firebase-messaging")
            .then((m) => m.requestPushNotificationPermission())
            .catch(() => {});
          toast.success(t("Order alerts enabled!", "Order alerts enabled!"));
        } else if (perm === "denied") {
          toast.error(t("Notifications blocked in browser settings. Please enable from the address bar icon.", "Notifications blocked in browser settings. Please enable from the address bar icon."));
        }
      });
      return;
    }
    toast.info(t("Enable notifications & loud order channel in App Settings", "Enable notifications & loud order channel in App Settings"));
    try {
      openNotificationSettings();
    } catch {}
    setTimeout(syncWithDevice, 700);
  };

  const handleAllowOverlay = () => {
    toast.info(t("Enable Display Over Other Apps in settings", "Enable Display Over Other Apps in settings"));
    try {
      requestOverlayPermission();
    } catch {}
    setTimeout(syncWithDevice, 700);
  };

  const handleAllowFullScreenIntent = () => {
    toast.info(t("Allow Full-Screen Lockscreen Alerts in settings", "Allow Full-Screen Lockscreen Alerts in settings"));
    try {
      requestFullScreenIntentPermission();
    } catch {}
    setTimeout(syncWithDevice, 700);
  };

  const handleAllowLocation = () => {
    try {
      requestLocationPermission(() => syncWithDevice());
    } catch {}
    setTimeout(syncWithDevice, 700);
  };

  const handleAllowCamera = () => {
    try {
      requestCameraPermission(() => syncWithDevice());
    } catch {}
    setTimeout(syncWithDevice, 700);
  };

  const handleToggleSoundTest = () => {
    if (isTestingSound) {
      stopPartnerOrderAlertRing();
      setIsTestingSound(false);
      toast.info(t("Audio test stopped.", "Audio test stopped."));
    } else {
      setIsTestingSound(true);
      startPartnerOrderAlertRing();
      toast.success(
        t(
          "Playing store order alert chime...",
          "Playing store order alert chime..."
        )
      );
      setTimeout(() => {
        stopPartnerOrderAlertRing();
        setIsTestingSound(false);
      }, 5000);
    }
  };

  const handleContinue = () => {
    if (!requiredGranted || !areAllMerchantPermissionsGranted()) {
      requestAllPermissions();
      handleAllowNotifications();
      toast.error(
        t(
          "Please allow all required notification & background permissions before onboarding.",
          "Please allow all required notification & background permissions before onboarding."
        )
      );
      return;
    }
    stopPartnerOrderAlertRing();
    setPermissionsOnboardingCompleted();
    import("@/api/core/firebase-messaging")
      .then((m) => m.requestPushNotificationPermission())
      .catch(() => {});
    navigate({ to: resolveDestination() as any, replace: true });
  };

  const permissionItems = [
    ...(isNative
      ? [
          {
            id: "battery",
            title: t("Background Battery Access", "Background Battery Access"),
            description: t(
              "Keep app active to receive new orders instantly even when phone screen is off.",
              "Keep app active to receive new orders instantly even when phone screen is off."
            ),
            icon: BatteryCharging,
            isAllowed: batteryIgnored,
            onAllow: handleAllowBattery,
          },
        ]
      : []),
    {
      id: "notifications",
      title: t("Order Siren & Notifications", "Order Siren & Notifications"),
      description: t(
        "Play loud commercial ringtone and show push alerts for instant order dispatch.",
        "Play loud commercial ringtone and show push alerts for instant order dispatch."
      ),
      icon: BellRing,
      isAllowed: notificationsAllowed,
      onAllow: handleAllowNotifications,
    },
    ...(isNative
      ? [
          {
            id: "overlay",
            title: t("Display Over Other Apps", "Display Over Other Apps"),
            description: t(
              "Show instant order popup over WhatsApp or other apps when a new order arrives.",
              "Show instant order popup over WhatsApp or other apps when a new order arrives."
            ),
            icon: Layers,
            isAllowed: overlaysAllowed,
            onAllow: handleAllowOverlay,
          },
          {
            id: "fsi",
            title: t("Lockscreen Full-Screen Alerts", "Lockscreen Full-Screen Alerts"),
            description: t(
              "Wake screen immediately on incoming order even if phone is locked.",
              "Wake screen immediately on incoming order even if phone is locked."
            ),
            icon: Smartphone,
            isAllowed: fsiAllowed,
            onAllow: handleAllowFullScreenIntent,
          },
        ]
      : []),
    {
      id: "location",
      title: t("Store GPS Location", "Store GPS Location"),
      description: t(
        "Share store location with delivery captains for hassle-free customer pickups.",
        "Share store location with delivery captains for hassle-free customer pickups."
      ),
      icon: MapPin,
      isAllowed: locationAllowed,
      onAllow: handleAllowLocation,
    },
    {
      id: "camera",
      title: t("Camera & Tag Scanning", "Camera & Tag Scanning"),
      description: t(
        "Scan garment QR tags and capture defect photos during intake and dispatch.",
        "Scan garment QR tags and capture defect photos during intake and dispatch."
      ),
      icon: Camera,
      isAllowed: cameraAllowed,
      onAllow: handleAllowCamera,
    },
  ];

  const destinationLabel = !isPartnerOnboarded(readSession("partner"))
    ? t("Continue to Onboarding", "Continue to Onboarding")
    : t("Continue to Orders", "Continue to Orders");

  return (
    <div className="min-h-screen bg-white text-zinc-950 pb-28">
      {/* Top Header */}
      <header className="sticky top-0 z-30 bg-white border-b border-zinc-200 px-4 pb-3.5 app-header-safe">
        <div className="mx-auto max-w-2xl flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                stopPartnerOrderAlertRing();
                const isManualManage =
                  typeof window !== "undefined" &&
                  window.location.search.includes("manage=true");
                if (isManualManage) {
                  const tsrIdx =
                    typeof window !== "undefined"
                      ? (window.history.state as { __TSR_index?: unknown } | null)?.__TSR_index
                      : 0;
                  if (typeof tsrIdx === "number" && tsrIdx > 0) {
                    window.history.back();
                  } else {
                    navigate({ to: resolveDestination() as any, replace: true });
                  }
                } else if (requiredGranted && areAllMerchantPermissionsGranted()) {
                  handleContinue();
                } else {
                  toast.info(
                    t(
                      "Allow all required permissions to continue",
                      "Allow all required permissions to continue"
                    )
                  );
                }
              }}
              className="flex size-9 items-center justify-center rounded-full bg-zinc-100 text-zinc-700 hover:bg-zinc-200 active:scale-95 transition cursor-pointer"
              title={t("Back", "Back")}
            >
              <ArrowLeft className="size-4" />
            </button>
            <div>
              <h1 className="text-base font-bold tracking-tight text-zinc-950">
                {t("Device Permissions & Alerts", "Device Permissions & Alerts")}
              </h1>
              <p className="text-xs text-zinc-500">
                {t(
                  "Configure background alerts for new incoming orders",
                  "Configure background alerts for new incoming orders"
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {isNative ? (
              <button
                type="button"
                onClick={openAppSettings}
                title={t("Open Device Settings", "Open Device Settings")}
                className="flex items-center gap-1.5 rounded-lg border border-zinc-200 px-2.5 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-100 active:scale-95 transition cursor-pointer"
              >
                <Smartphone className="size-3.5" />
                <span>{t("Settings", "Settings")}</span>
              </button>
            ) : null}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-2xl px-4 pt-5 space-y-4">
        {/* Permission Cards List */}
        <div className="space-y-3">
          {permissionItems.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.id}
                className="flex items-center justify-between gap-3 p-4 rounded-xl border border-zinc-200 bg-white hover:border-zinc-300 transition-colors"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <div
                    className={`flex size-10 shrink-0 items-center justify-center rounded-xl border ${item.isAllowed
                      ? "bg-zinc-100 text-zinc-900 border-zinc-200"
                      : "bg-zinc-50 text-zinc-600 border-zinc-200"
                      }`}
                  >
                    <Icon className="size-5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-zinc-950 truncate">
                      {item.title}
                    </h3>
                    <p className="text-xs text-zinc-500 mt-0.5 leading-relaxed">
                      {item.description}
                    </p>
                  </div>
                </div>

                <div className="shrink-0">
                  {item.isAllowed ? (
                    <button
                      type="button"
                      onClick={item.onAllow}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-1.5 text-xs font-semibold text-emerald-700 cursor-pointer active:scale-95 transition-all"
                      title={t("Permission enabled", "Permission enabled")}
                    >
                      <Check className="size-3.5" />
                      <span>{t("Allowed", "Allowed")}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={item.onAllow}
                      className="rounded-lg bg-zinc-950 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-black active:scale-95 transition-all shadow-xs cursor-pointer"
                    >
                      {t("Allow", "Allow")}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Ringtone Audio Test Card */}
        <div className="flex items-center justify-between gap-3 p-4 rounded-xl border border-zinc-200 bg-white">
          <div className="flex items-center gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-zinc-100 border border-zinc-200 text-zinc-900">
              <Volume2 className="size-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-zinc-950">
                {t("Test Order Ringtone", "Test Order Ringtone")}
              </h3>
              <p className="text-xs text-zinc-500">
                {t(
                  "Check commercial alert sound and vibration",
                  "Check commercial alert sound and vibration"
                )}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleToggleSoundTest}
            className={`flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold transition-all cursor-pointer shadow-xs ${isTestingSound
              ? "bg-red-600 text-white hover:bg-red-700"
              : "bg-zinc-950 text-white hover:bg-black active:scale-95"
              }`}
          >
            {isTestingSound ? (
              <>
                <VolumeX className="size-3.5" />
                <span>{t("Stop Sound", "Stop Sound")}</span>
              </>
            ) : (
              <>
                <Volume2 className="size-3.5" />
                <span>{t("Test Chime", "Test Chime")}</span>
              </>
            )}
          </button>
        </div>
      </main>

      {/* Bottom Action Bar */}
      <div className="fixed bottom-0 left-0 right-0 z-40 bg-white border-t border-zinc-200 px-4 py-3.5 shadow-md">
        <div className="mx-auto max-w-2xl flex items-center justify-end">
          <button
            type="button"
            onClick={handleContinue}
            className={`w-full sm:w-auto flex items-center justify-center gap-2 rounded-xl px-6 py-2.5 text-xs font-bold transition-all shadow-xs cursor-pointer ${
              requiredGranted
                ? "bg-emerald-600 text-white hover:bg-emerald-700 active:scale-95"
                : "bg-zinc-950 text-white hover:bg-black active:scale-95"
            }`}
          >
            <span>
              {requiredGranted
                ? destinationLabel
                : t("Grant Required Permissions to Continue", "Grant Required Permissions to Continue")}
            </span>
            <ArrowRight className="size-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

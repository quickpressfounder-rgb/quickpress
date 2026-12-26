import { useNavigate } from "@tanstack/react-router";
import {
  AlertCircle,
  ArrowLeft,
  Bike,
  Calendar,
  Check,
  ChevronRight,
  Clock3,
  CreditCard,
  ExternalLink,
  FileText,
  Gauge,
  Globe,
  Laptop,
  MapPin,
  Power,
  Scale,
  ShieldCheck,
  Sliders,
  Smartphone,
  Timer,
  Trash2,
  Volume2,
  X,
  Zap,
} from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import {
  closePartnerAccount,
  fetchBusinessSettings,
  fetchPartnerSecuritySessions,
  getCachedPartnerProfile,
  revokeOtherPartnerSessions,
  updateBusinessSettings,
  type PartnerSessionItem,
} from "@/api/partner/partner-profile-api";
import type { BusinessSettings } from "@/shared/types/partner";
import { Toaster } from "@/shared/ui/sonner";
import { PartnerLayout } from "../components/layout/PartnerLayout";
import { PartnerListSkeleton } from "../components/PartnerSkeletons";
import { ShopCapacityModal } from "../components/shop/ShopCapacityModal";
import { ShopCoverageModal } from "../components/shop/ShopCoverageModal";
import { BottomSelect, SegmentedDateSelector } from "../components/common/MobileSelectSheet";
import { ShopHoursModal } from "../components/shop/ShopHoursModal";
import { usePartnerContext } from "../context/PartnerContext";
import { usePartnerResource } from "../hooks/use-partner-resource";
import { SUPPORTED_LANGUAGES, type LanguageCode, useLanguage } from "../lib/i18n";
import { testPartnerSoundAndVibration } from "../lib/partner-order-alert-sound";
import { partnerRoutes } from "../navigation/partner-routes";

function SwitchToggle({
  checked,
  onChange,
  disabled = false,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        if (!disabled) onChange(!checked);
      }}
      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
        disabled
          ? "cursor-not-allowed bg-zinc-200 opacity-60"
          : checked
            ? "bg-[#0055FF]"
            : "bg-zinc-300"
      }`}
    >
      <span
        aria-hidden="true"
        className={`pointer-events-none inline-block size-5 transform rounded-full bg-white shadow-xs transition-transform ${
          checked ? "translate-x-5.5" : "translate-x-0.5"
        }`}
      />
    </button>
  );
}

function AppLanguageCard() {
  const { language, setLanguage, t } = useLanguage();

  const handleSelect = (code: LanguageCode, nativeName: string) => {
    setLanguage(code);
    toast.success(
      t(
        "settings.languageSavedToast",
        { language: nativeName },
        `App language changed to ${nativeName}`,
      ),
    );
  };

  return (
    <section className="space-y-2">
      <h2 className="px-1 text-[11px] font-extrabold uppercase tracking-wider text-zinc-500">
        {t("settings.appLanguage", "App Language")}
      </h2>

      <div className="rounded-[20px] border border-zinc-200/90 bg-white p-4 space-y-3">
        <p className="text-xs font-medium text-zinc-500">
          {t(
            "settings.appLanguageSubtitle",
            "Choose your preferred display language across the Partner App",
          )}
        </p>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
          {SUPPORTED_LANGUAGES.map((lang) => {
            const isSelected = language === lang.code;
            return (
              <button
                key={lang.code}
                type="button"
                onClick={() => handleSelect(lang.code, lang.nativeName)}
                className={`flex items-center justify-between gap-2 rounded-2xl border p-2.5 text-left transition-colors cursor-pointer ${
                  isSelected
                    ? "border-[#0055FF] bg-[#F4F7FF]"
                    : "border-zinc-200 bg-[#F6F7F9]/60 hover:bg-white hover:border-zinc-300"
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`flex size-7.5 shrink-0 items-center justify-center rounded-xl text-xs font-extrabold ${
                      isSelected ? "bg-[#0055FF] text-white" : "bg-white text-zinc-800 border border-zinc-200"
                    }`}
                  >
                    {lang.scriptBadge}
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-xs font-extrabold text-zinc-950">
                      {lang.nativeName}
                    </div>
                    <div className="truncate text-[10px] font-medium text-zinc-500">
                      {lang.englishName}
                    </div>
                  </div>
                </div>
                {isSelected && <Check className="size-3.5 shrink-0 text-[#0055FF]" strokeWidth={2.8} />}
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}

export function BusinessSettingsScreen() {
  const navigate = useNavigate();
  const { t } = useLanguage();
  const { isOnline, setOnline } = usePartnerContext();
  const { data: settings, setData } = usePartnerResource(fetchBusinessSettings);

  // Account Closure State
  const [closeAccountOpen, setCloseAccountOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const [panInput, setPanInput] = useState("");
  const [dobInput, setDobInput] = useState("");
  const [closureReason, setClosureReason] = useState("Relocating business / Moving store");
  const [confirmCheck, setConfirmCheck] = useState(false);
  const [closureError, setClosureError] = useState<string | null>(null);

  // Modals
  const [devicesModalOpen, setDevicesModalOpen] = useState(false);
  const [legalModalOpen, setLegalModalOpen] = useState(false);
  const [sessions, setSessions] = useState<PartnerSessionItem[]>([]);
  const [revokingOthers, setRevokingOthers] = useState(false);

  const [hoursModalOpen, setHoursModalOpen] = useState(false);
  const [coverageModalOpen, setCoverageModalOpen] = useState(false);
  const [capacityModalOpen, setCapacityModalOpen] = useState(false);

  useEffect(() => {
    let mounted = true;
    fetchPartnerSecuritySessions()
      .then((sessResp) => {
        if (mounted && sessResp?.sessions) setSessions(sessResp.sessions);
      })
      .catch(() => undefined);
    return () => {
      mounted = false;
    };
  }, []);

  const handleRevokeOtherSessions = async () => {
    setRevokingOthers(true);
    try {
      const res = await revokeOtherPartnerSessions();
      toast.success(res?.message || "All other active device sessions logged out.");
      const refreshed = await fetchPartnerSecuritySessions().catch(() => null);
      if (refreshed?.sessions) setSessions(refreshed.sessions);
    } catch (err: any) {
      toast.error(err?.message || "Failed to log out other devices.");
    } finally {
      setRevokingOthers(false);
    }
  };

  const resetClosureDialog = () => {
    setCloseAccountOpen(false);
    setClosureError(null);
    setPanInput("");
    setDobInput("");
    setConfirmCheck(false);
  };

  const handleExecuteAccountClosure = async () => {
    setClosureError(null);
    const cleanPan = panInput.replace(/[\s-]/g, "").trim().toUpperCase();
    const cleanDob = dobInput.trim();

    if (cleanPan.length !== 10) {
      setClosureError("Please enter your valid 10-character registered Business PAN number.");
      return;
    }
    if (!cleanDob) {
      setClosureError("Please select your registered Date of Birth (DOB).");
      return;
    }
    if (!confirmCheck) {
      setClosureError("Please confirm account deletion before proceeding.");
      return;
    }

    setClosing(true);
    try {
      const res = await closePartnerAccount({
        pan: cleanPan,
        dob: cleanDob,
        reason: closureReason,
      });
      toast.success(res?.message || "Store account permanently closed.");
      setCloseAccountOpen(false);
      try {
        localStorage.removeItem("auth_token");
        localStorage.removeItem("qp_token");
        localStorage.removeItem("quickpress_partner_session");
        sessionStorage.clear();
      } catch {}
      setTimeout(() => {
        window.location.href = "/auth";
      }, 700);
    } catch (err: any) {
      const msg =
        err?.message ||
        err?.detail ||
        "Identity verification failed. PAN or Date of Birth does not match registered record.";
      setClosureError(msg);
      toast.error(msg);
    } finally {
      setClosing(false);
    }
  };

  const isStoreEffectivelyOpen =
    settings !== null && typeof settings?.isStoreOpen === "boolean"
      ? settings.isStoreOpen && isOnline
      : isOnline;

  const patch = async (next: Partial<BusinessSettings>, message: string) => {
    if (!settings) return;
    const previousSettings = settings;
    const nextSettings = { ...settings, ...next };
    if (typeof next.isStoreOpen === "boolean") {
      nextSettings.manualOverride = true;
      nextSettings.manualOverrideAction = next.isStoreOpen ? "online" : "offline";
      if (!next.isStoreOpen) nextSettings.scheduleStatusText = "Manually Paused (Offline)";
    }
    if (next.manualOverride === false) {
      nextSettings.manualOverride = false;
      nextSettings.manualOverrideAction = null;
    }
    setData(nextSettings);

    try {
      const res = await updateBusinessSettings(next);
      const saved = res.settings || nextSettings;
      setData(saved);
      if (typeof next.isStoreOpen === "boolean") {
        await setOnline(saved.isStoreOpen);
      } else if (typeof next.acceptingNewOrders === "boolean" && !next.acceptingNewOrders) {
        await setOnline(false);
      }
      toast.success(message);
    } catch {
      setData(previousSettings);
      toast.error(t("Failed to save setting", "Failed to save setting"));
    }
  };

  const handleGoBack = () => {
    if (window.history.length > 1) {
      window.history.back();
    } else {
      void navigate({ to: partnerRoutes.dashboard });
    }
  };

  const autoScheduleEnabled = settings?.autoScheduleEnabled ?? true;

  return (
    <PartnerLayout
      activeTab="profile"
      hideBottomNav={true}
      title={t("Store Settings", "Store Settings")}
      subtitle={t("Operational rules & preferences", "Operational rules & preferences")}
    >
      <div className="min-h-full bg-[#F6F7F9] pb-24 md:pb-12 text-zinc-950">
        {/* Sticky Unified Header */}
        <header className="sticky top-0 md:top-14 z-30 border-b border-zinc-200/80 bg-white/95 backdrop-blur-md app-header-safe">
          <div className="mx-auto flex h-14 max-w-4xl items-center gap-3 px-4 sm:px-6">
            <button
              type="button"
              onClick={handleGoBack}
              aria-label="Back"
              className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-zinc-200 bg-[#F6F7F9] text-zinc-900 hover:bg-zinc-100 active:scale-95 transition-all cursor-pointer"
            >
              <ArrowLeft className="size-4" />
            </button>
            <div className="min-w-0">
              <h1 className="truncate text-[15px] sm:text-base font-extrabold tracking-tight text-zinc-950">
                {t("Store Settings", "Store Settings")}
              </h1>
              <p className="truncate text-[11px] font-semibold text-zinc-500">
                {t("Operating rules, capacities & security", "Operating rules, capacities & security")}
              </p>
            </div>
          </div>
        </header>

        {/* Main Workspace */}
        <div className="mx-auto w-full max-w-4xl px-4 py-4 sm:px-6 sm:py-6 space-y-5">
          {!settings ? (
            <PartnerListSkeleton />
          ) : (
            <>
              {/* Master Store Availability Switch */}
              <div
                onClick={() =>
                  void patch(
                    { isStoreOpen: !isStoreEffectivelyOpen },
                    !isStoreEffectivelyOpen ? "Store opened" : "Store closed",
                  )
                }
                className={`flex items-center justify-between gap-3 rounded-[20px] border border-zinc-200/90 border-t-[3px] bg-white p-4 cursor-pointer transition-colors ${
                  isStoreEffectivelyOpen ? "border-t-emerald-600" : "border-t-zinc-400"
                }`}
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div
                    className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${
                      isStoreEffectivelyOpen
                        ? "bg-emerald-50 text-emerald-700"
                        : "bg-[#F6F7F9] text-zinc-500"
                    }`}
                  >
                    <Power className="size-5" strokeWidth={2.2} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[14px] font-extrabold text-zinc-950">
                      {isStoreEffectivelyOpen
                        ? t("Store is Open", "Store is Open")
                        : t("Store is Paused", "Store is Paused")}
                    </p>
                    <p className="text-[11.5px] font-medium text-zinc-500 truncate">
                      {isStoreEffectivelyOpen
                        ? t("Accepting customer laundry orders", "Accepting customer laundry orders")
                        : t("Switch on to accept orders", "Switch on to accept orders")}
                    </p>
                  </div>
                </div>

                <SwitchToggle
                  label="Store Open"
                  checked={isStoreEffectivelyOpen}
                  onChange={(next) =>
                    void patch({ isStoreOpen: next }, next ? "Store opened" : "Store closed")
                  }
                />
              </div>

              {/* Manual Override Notice */}
              {settings.manualOverride && settings.manualOverrideAction === "offline" && (
                <div className="flex items-center justify-between gap-3 rounded-[16px] border border-amber-200 bg-amber-50/80 p-3.5">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-extrabold text-amber-950">
                      {t("Manually Paused (Offline)", "Manually Paused (Offline)")}
                    </p>
                    <p className="mt-0.5 text-[11px] font-medium text-amber-800">
                      {t(
                        `Auto-schedule paused until tomorrow at ${settings.openingTime}.`,
                        `Auto-schedule paused until tomorrow at ${settings.openingTime}.`,
                      )}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void patch({ manualOverride: false }, "Auto schedule resumed")}
                    className="shrink-0 rounded-xl bg-amber-600 hover:bg-amber-700 px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
                  >
                    {t("Resume Auto", "Resume Auto")}
                  </button>
                </div>
              )}

              <div className="grid gap-5 lg:grid-cols-2">
                {/* Order Controls */}
                <section className="space-y-2">
                  <h2 className="px-1 text-[11px] font-extrabold uppercase tracking-wider text-zinc-500">
                    {t("Order Controls", "Order Controls")}
                  </h2>

                  <div className="overflow-hidden rounded-[20px] border border-zinc-200/90 bg-white divide-y divide-zinc-100">
                    <div
                      onClick={() =>
                        void patch(
                          { autoScheduleEnabled: !autoScheduleEnabled },
                          !autoScheduleEnabled
                            ? "Auto store schedule enabled"
                            : "Auto store schedule disabled",
                        )
                      }
                      className="flex items-center justify-between gap-3 p-4 hover:bg-zinc-50/70 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#F4F7FF] text-[#0055FF]">
                          <Clock3 className="size-4.5" />
                        </span>
                        <div className="min-w-0">
                          <p className="text-[13px] font-bold text-zinc-950">
                            {t("Auto Open & Close", "Auto Open & Close")}
                          </p>
                          <p className="text-[11px] font-medium text-zinc-500 truncate">
                            {autoScheduleEnabled
                              ? `${settings.openingTime} – ${settings.closingTime}`
                              : t("Manual store control", "Manual store control")}
                          </p>
                        </div>
                      </div>
                      <SwitchToggle
                        label="Auto Open & Close"
                        checked={autoScheduleEnabled}
                        onChange={(next) =>
                          void patch(
                            { autoScheduleEnabled: next },
                            next ? "Auto store schedule enabled" : "Auto store schedule disabled",
                          )
                        }
                      />
                    </div>

                    <div
                      onClick={() =>
                        void patch(
                          { acceptingNewOrders: !settings.acceptingNewOrders },
                          !settings.acceptingNewOrders ? "Accepting orders" : "Orders paused",
                        )
                      }
                      className="flex items-center justify-between gap-3 p-4 hover:bg-zinc-50/70 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#F4F7FF] text-[#0055FF]">
                          <Bike className="size-4.5" />
                        </span>
                        <div className="min-w-0">
                          <p className="text-[13px] font-bold text-zinc-950">
                            {t("Accepting New Orders", "Accepting New Orders")}
                          </p>
                          <p className="text-[11px] font-medium text-zinc-500 truncate">
                            {t("Pause if machines are at full load", "Pause if machines are at full load")}
                          </p>
                        </div>
                      </div>
                      <SwitchToggle
                        label="Accepting New Orders"
                        checked={settings.acceptingNewOrders}
                        onChange={(next) =>
                          void patch(
                            { acceptingNewOrders: next },
                            next ? "Accepting orders" : "Orders paused",
                          )
                        }
                      />
                    </div>

                    <div
                      onClick={() =>
                        void patch(
                          { autoAcceptOrders: !settings.autoAcceptOrders },
                          `Auto-Accept Orders ${!settings.autoAcceptOrders ? "enabled" : "disabled"}`,
                        )
                      }
                      className="flex items-center justify-between gap-3 p-4 hover:bg-zinc-50/70 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#F4F7FF] text-[#0055FF]">
                          <Zap className="size-4.5" />
                        </span>
                        <div className="min-w-0">
                          <p className="text-[13px] font-bold text-zinc-950">
                            {t("Auto-Accept Orders", "Auto-Accept Orders")}
                          </p>
                          <p className="text-[11px] font-medium text-zinc-500 truncate">
                            {t("Automatically accept incoming bookings", "Automatically accept incoming bookings")}
                          </p>
                        </div>
                      </div>
                      <SwitchToggle
                        label="Auto-Accept Orders"
                        checked={Boolean(settings.autoAcceptOrders)}
                        onChange={(val) =>
                          void patch(
                            { autoAcceptOrders: val },
                            `Auto-Accept Orders ${val ? "enabled" : "disabled"}`,
                          )
                        }
                      />
                    </div>

                    <div
                      onClick={() =>
                        void patch(
                          { expressDelivery: !settings.expressDelivery },
                          "Express delivery updated",
                        )
                      }
                      className="flex items-center justify-between gap-3 p-4 hover:bg-zinc-50/70 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#F4F7FF] text-[#0055FF]">
                          <Timer className="size-4.5" />
                        </span>
                        <div className="min-w-0">
                          <p className="text-[13px] font-bold text-zinc-950">
                            {t("Express Delivery", "Express Delivery")}
                          </p>
                          <p className="text-[11px] font-medium text-zinc-500 truncate">
                            {t("12-hour rush turnaround", "12-hour rush turnaround")}
                          </p>
                        </div>
                      </div>
                      <SwitchToggle
                        label="Express Delivery"
                        checked={settings.expressDelivery}
                        onChange={(next) =>
                          void patch({ expressDelivery: next }, "Express delivery updated")
                        }
                      />
                    </div>

                    <div
                      onClick={() =>
                        navigate({ to: partnerRoutes.permissions, search: { manage: "true" } as any })
                      }
                      className="flex items-center justify-between gap-3 p-4 hover:bg-zinc-50/70 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#F6F7F9] text-zinc-800">
                          <ShieldCheck className="size-4.5" />
                        </span>
                        <div className="min-w-0">
                          <p className="text-[13px] font-bold text-zinc-950">
                            {t("Background Alerts & Permissions", "Background Alerts & Permissions")}
                          </p>
                          <p className="text-[11px] font-medium text-zinc-500 truncate">
                            {t("Lockscreen wakeup & battery optimization", "Lockscreen wakeup & battery optimization")}
                          </p>
                        </div>
                      </div>
                      <ChevronRight className="size-4 text-zinc-400 shrink-0" />
                    </div>

                    <div
                      onClick={() => {
                        testPartnerSoundAndVibration();
                        toast.success(t("Order alert chime ringing!", "Order alert chime ringing!"));
                      }}
                      className="flex items-center justify-between gap-3 p-4 hover:bg-zinc-50/70 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#F4F7FF] text-[#0055FF]">
                          <Volume2 className="size-4.5" />
                        </span>
                        <div className="min-w-0">
                          <p className="text-[13px] font-bold text-zinc-950">
                            {t("Order Alert Ringtone", "Order Alert Ringtone")}
                          </p>
                          <p className="text-[11px] font-medium text-zinc-500 truncate">
                            {t("Test store chime & buzzer", "Test store chime & buzzer")}
                          </p>
                        </div>
                      </div>
                      <span className="shrink-0 rounded-xl bg-[#F4F7FF] px-3 py-1.5 text-[11.5px] font-bold text-[#0055FF]">
                        {t("Play", "Play")}
                      </span>
                    </div>
                  </div>
                </section>

                {/* Store Limits & Timings */}
                <section className="space-y-2">
                  <h2 className="px-1 text-[11px] font-extrabold uppercase tracking-wider text-zinc-500">
                    {t("Store Limits & Timings", "Store Limits & Timings")}
                  </h2>

                  <div className="overflow-hidden rounded-[20px] border border-zinc-200/90 bg-white divide-y divide-zinc-100">
                    <button
                      type="button"
                      onClick={() => setHoursModalOpen(true)}
                      className="flex w-full items-center justify-between gap-3 p-4 text-left hover:bg-zinc-50/70 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#F6F7F9] text-zinc-800">
                          <Clock3 className="size-4.5" />
                        </span>
                        <span className="text-[13px] font-bold text-zinc-950 truncate">
                          {t("Working Hours", "Working Hours")}
                        </span>
                      </div>
                      <span className="inline-flex items-center gap-1 text-xs font-bold text-[#0055FF] tabular-nums shrink-0">
                        {settings.openingTime} – {settings.closingTime}
                        <ChevronRight className="size-3.5 text-zinc-400" />
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setCoverageModalOpen(true)}
                      className="flex w-full items-center justify-between gap-3 p-4 text-left hover:bg-zinc-50/70 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#F6F7F9] text-zinc-800">
                          <Gauge className="size-4.5" />
                        </span>
                        <span className="text-[13px] font-bold text-zinc-950 truncate">
                          {t("Coverage Radius", "Coverage Radius")}
                        </span>
                      </div>
                      <span className="inline-flex items-center gap-1 text-xs font-bold text-zinc-600 tabular-nums shrink-0">
                        {settings.pickupRadiusKm} km / {settings.deliveryRadiusKm || 10} km
                        <ChevronRight className="size-3.5 text-zinc-400" />
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setCoverageModalOpen(true)}
                      className="flex w-full items-center justify-between gap-3 p-4 text-left hover:bg-zinc-50/70 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#F6F7F9] text-zinc-800">
                          <MapPin className="size-4.5" />
                        </span>
                        <span className="text-[13px] font-bold text-zinc-950 truncate">
                          {t("Service PIN Codes", "Service PIN Codes")}
                        </span>
                      </div>
                      <span className="inline-flex items-center gap-1 text-xs font-bold text-zinc-600 tabular-nums shrink-0">
                        {settings.servicePincodes?.length || 0} PINs
                        <ChevronRight className="size-3.5 text-zinc-400" />
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setCapacityModalOpen(true)}
                      className="flex w-full items-center justify-between gap-3 p-4 text-left hover:bg-zinc-50/70 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#F6F7F9] text-zinc-800">
                          <Sliders className="size-4.5" />
                        </span>
                        <span className="text-[13px] font-bold text-zinc-950 truncate">
                          {t("Daily Order Cap", "Daily Order Cap")}
                        </span>
                      </div>
                      <span className="inline-flex items-center gap-1 text-xs font-bold text-zinc-600 tabular-nums shrink-0">
                        {settings.dailyOrderCap} orders
                        <ChevronRight className="size-3.5 text-zinc-400" />
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setHoursModalOpen(true)}
                      className="flex w-full items-center justify-between gap-3 p-4 text-left hover:bg-zinc-50/70 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#F6F7F9] text-zinc-800">
                          <Calendar className="size-4.5" />
                        </span>
                        <span className="text-[13px] font-bold text-zinc-950 truncate">
                          {t("Weekly Off Day", "Weekly Off Day")}
                        </span>
                      </div>
                      <span className="inline-flex items-center gap-1 text-xs font-bold text-zinc-600 shrink-0">
                        {settings.weeklyOff || t("None", "None")}
                        <ChevronRight className="size-3.5 text-zinc-400" />
                      </span>
                    </button>
                  </div>
                </section>
              </div>

              {/* App Language */}
              <AppLanguageCard />

              {/* Security, Policies & Account */}
              <section className="space-y-2">
                <h2 className="px-1 text-[11px] font-extrabold uppercase tracking-wider text-zinc-500">
                  {t("Security & Policies", "Security & Policies")}
                </h2>

                <div className="overflow-hidden rounded-[20px] border border-zinc-200/90 bg-white divide-y divide-zinc-100">
                  <button
                    type="button"
                    onClick={() => setDevicesModalOpen(true)}
                    className="flex w-full items-center justify-between gap-3 p-4 text-left hover:bg-zinc-50/70 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#F6F7F9] text-zinc-800">
                        <Smartphone className="size-4.5" />
                      </span>
                      <span className="text-[13px] font-bold text-zinc-950 truncate">
                        {t("Logged-in Devices", "Logged-in Devices")}
                      </span>
                    </div>
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-zinc-500 tabular-nums shrink-0">
                      {sessions.length || 1}
                      <ChevronRight className="size-3.5 text-zinc-400" />
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setLegalModalOpen(true)}
                    className="flex w-full items-center justify-between gap-3 p-4 text-left hover:bg-zinc-50/70 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#F6F7F9] text-zinc-800">
                        <Scale className="size-4.5" />
                      </span>
                      <span className="text-[13px] font-bold text-zinc-950 truncate">
                        {t("Legal & Privacy", "Legal & Privacy")}
                      </span>
                    </div>
                    <ChevronRight className="size-4 text-zinc-400 shrink-0" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setCloseAccountOpen(true)}
                    className="flex w-full items-center justify-between gap-3 p-4 text-left hover:bg-rose-50/50 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-600">
                        <Trash2 className="size-4.5" />
                      </span>
                      <span className="text-[13px] font-bold text-rose-600 truncate">
                        {t("Request Store Account Closure", "Request Store Account Closure")}
                      </span>
                    </div>
                    <ChevronRight className="size-4 text-rose-400 shrink-0" />
                  </button>
                </div>
              </section>
            </>
          )}
        </div>
      </div>

      {/* Store Account Closure Dialog */}
      {closeAccountOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/50 backdrop-blur-xs p-4">
          <div className="w-full max-w-lg rounded-3xl bg-white p-6 shadow-2xl border border-zinc-200 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start gap-3">
              <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-rose-50 text-rose-600">
                <Trash2 className="size-5" />
              </span>
              <div className="min-w-0 flex-1">
                <h3 className="text-base font-extrabold text-zinc-950">
                  {t("Store Account Deletion", "Store Account Deletion")}
                </h3>
                <p className="text-xs font-medium text-zinc-500 mt-0.5">
                  {t(
                    "Verify Business PAN & Owner DOB to close your QuickPress store.",
                    "Verify Business PAN & Owner DOB to close your QuickPress store.",
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={resetClosureDialog}
                className="flex size-8 items-center justify-center rounded-full bg-[#F6F7F9] text-zinc-600 hover:bg-zinc-200 cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>

            {closureError ? (
              <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-bold text-rose-700">
                <AlertCircle className="size-4 shrink-0 mt-0.5" />
                <span>{closureError}</span>
              </div>
            ) : null}

            <div className="space-y-3">
              <div>
                <label className="block text-[11px] font-bold text-zinc-500 mb-1">
                  {t("Business PAN Number", "Business PAN Number")} *
                </label>
                <div className="relative">
                  <CreditCard className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-zinc-400" />
                  <input
                    type="text"
                    maxLength={10}
                    value={panInput}
                    onChange={(e) => {
                      setPanInput(e.target.value.toUpperCase());
                      if (closureError) setClosureError(null);
                    }}
                    placeholder="ABCDE1234F"
                    className="h-10.5 w-full rounded-xl border border-zinc-200 bg-[#F6F7F9] pl-9 pr-3 text-xs font-mono font-bold uppercase text-zinc-950 focus:bg-white focus:border-[#0055FF] outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-zinc-500 mb-1">
                  {t("Owner Date of Birth", "Owner Date of Birth")} *
                </label>
                <SegmentedDateSelector
                  value={dobInput}
                  onChange={(next) => {
                    setDobInput(next);
                    if (closureError) setClosureError(null);
                  }}
                  minYear={1952}
                  maxYear={2007}
                  yearOrder="desc"
                  title={t("Owner Date of Birth", "Owner Date of Birth")}
                  error={Boolean(closureError)}
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-zinc-500 mb-1">
                  {t("Reason for Closure", "Reason for Closure")}
                </label>
                <BottomSelect
                  value={closureReason}
                  onChange={setClosureReason}
                  options={[
                    "Relocating business / Moving store",
                    "Operational hiatus / Taking a break",
                    "Switching business model",
                    "Personal reasons",
                    "Other reasons",
                  ]}
                  placeholder="Select Reason"
                  title={t("Reason for Closure", "Reason for Closure")}
                  searchable={false}
                  className="h-10.5 w-full rounded-xl border border-zinc-200 bg-[#F6F7F9] px-3 text-xs font-bold text-zinc-950 flex items-center justify-between gap-2 text-left cursor-pointer"
                />
              </div>

              <label className="flex items-start gap-2.5 rounded-xl border border-zinc-200 bg-[#F6F7F9] p-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={confirmCheck}
                  onChange={(e) => setConfirmCheck(e.target.checked)}
                  className="mt-0.5 size-4 rounded border-zinc-300 accent-rose-600 cursor-pointer"
                />
                <span className="text-[11.5px] font-medium text-zinc-700 leading-relaxed">
                  {t(
                    "I confirm permanent de-listing of my store and verify active orders are 0.",
                    "I confirm permanent de-listing of my store and verify active orders are 0.",
                  )}
                </span>
              </label>
            </div>

            <div className="flex gap-2.5 pt-1">
              <button
                type="button"
                onClick={resetClosureDialog}
                disabled={closing}
                className="flex-1 h-10.5 rounded-xl border border-zinc-200 bg-white text-xs font-bold text-zinc-700 hover:bg-zinc-50 cursor-pointer"
              >
                {t("Cancel", "Cancel")}
              </button>
              <button
                type="button"
                onClick={handleExecuteAccountClosure}
                disabled={closing || !panInput || !dobInput || !confirmCheck}
                className="flex-1 h-10.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-xs font-extrabold text-white disabled:opacity-40 cursor-pointer"
              >
                {closing ? t("Closing...", "Closing...") : t("Close Store", "Close Store")}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Logged-in Devices Modal */}
      {devicesModalOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/50 backdrop-blur-xs p-4">
          <div className="w-full max-w-lg rounded-3xl bg-white p-6 shadow-2xl border border-zinc-200 space-y-4 max-h-[88vh] overflow-y-auto">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-base font-extrabold text-zinc-950">
                {t("Logged-in Devices", "Logged-in Devices")}
              </h3>
              <button
                type="button"
                onClick={() => setDevicesModalOpen(false)}
                className="flex size-8 items-center justify-center rounded-full bg-[#F6F7F9] text-zinc-600 hover:bg-zinc-200 cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#DBE4FF] bg-[#F4F7FF] p-3.5">
              <div className="flex items-center gap-3 min-w-0">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-white text-[#0055FF]">
                  <Laptop className="size-5" />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-xs font-extrabold text-zinc-950">
                    {sessions[0]?.deviceName || "Current Store Terminal"}
                  </p>
                  <p className="truncate text-[11px] font-medium text-zinc-600">
                    {sessions[0]?.browser || "Web"} · IP {sessions[0]?.ipAddress || "Active"}
                  </p>
                </div>
              </div>
              <span className="text-[11px] font-bold text-[#0055FF] shrink-0">
                {t("Current", "Current")}
              </span>
            </div>

            {sessions.length > 1 ? (
              <div className="space-y-2 max-h-48 overflow-y-auto">
                {sessions.slice(1).map((s, idx) => (
                  <div
                    key={s.id || idx}
                    className="flex items-center gap-3 rounded-2xl border border-zinc-200 bg-[#F6F7F9] p-3"
                  >
                    <Smartphone className="size-4 text-zinc-600 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-bold text-zinc-950">
                        {s.deviceName || "Merchant Terminal"}
                      </p>
                      <p className="truncate text-[10.5px] font-medium text-zinc-500">
                        {s.browser || "Browser"} · IP {s.ipAddress || "Active"}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="rounded-2xl bg-[#F6F7F9] p-3.5 text-center text-xs font-medium text-zinc-500">
                {t("No other active device sessions.", "No other active device sessions.")}
              </p>
            )}

            <button
              type="button"
              onClick={handleRevokeOtherSessions}
              disabled={revokingOthers || sessions.length <= 1}
              className="w-full h-10.5 rounded-xl border border-rose-200 bg-rose-50 text-xs font-bold text-rose-600 hover:bg-rose-100 disabled:opacity-40 cursor-pointer"
            >
              {revokingOthers
                ? t("Logging out...", "Logging out...")
                : t("Log Out All Other Devices", "Log Out All Other Devices")}
            </button>
          </div>
        </div>
      ) : null}

      {/* Legal & Privacy Modal */}
      {legalModalOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/50 backdrop-blur-xs p-4">
          <div className="w-full max-w-lg rounded-3xl bg-white p-6 shadow-2xl border border-zinc-200 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-base font-extrabold text-zinc-950">
                {t("Legal & Privacy", "Legal & Privacy")}
              </h3>
              <button
                type="button"
                onClick={() => setLegalModalOpen(false)}
                className="flex size-8 items-center justify-center rounded-full bg-[#F6F7F9] text-zinc-600 hover:bg-zinc-200 cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="overflow-hidden rounded-[18px] border border-zinc-200 divide-y divide-zinc-100">
              <button
                type="button"
                onClick={() => {
                  setLegalModalOpen(false);
                  void navigate({ to: "/legal/$docSlug", params: { docSlug: "privacy-policy" } });
                }}
                className="flex w-full items-center justify-between gap-3 p-3.5 text-left hover:bg-zinc-50 cursor-pointer"
              >
                <div className="flex items-center gap-3">
                  <span className="flex size-9 items-center justify-center rounded-xl bg-[#F4F7FF] text-[#0055FF]">
                    <ShieldCheck className="size-4.5" />
                  </span>
                  <span className="text-[13px] font-bold text-zinc-950">
                    {t("Privacy Policy", "Privacy Policy")}
                  </span>
                </div>
                <ChevronRight className="size-4 text-zinc-400" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setLegalModalOpen(false);
                  void navigate({ to: "/legal/$docSlug", params: { docSlug: "terms" } });
                }}
                className="flex w-full items-center justify-between gap-3 p-3.5 text-left hover:bg-zinc-50 cursor-pointer"
              >
                <div className="flex items-center gap-3">
                  <span className="flex size-9 items-center justify-center rounded-xl bg-[#F6F7F9] text-zinc-800">
                    <FileText className="size-4.5" />
                  </span>
                  <span className="text-[13px] font-bold text-zinc-950">
                    {t("Terms & Merchant SLA", "Terms & Merchant SLA")}
                  </span>
                </div>
                <ChevronRight className="size-4 text-zinc-400" />
              </button>

              <a
                href="mailto:official.quickpress@gmail.com?subject=Partner%20Grievance%20Redressal"
                className="flex items-center justify-between gap-3 p-3.5 hover:bg-zinc-50"
              >
                <div className="flex items-center gap-3">
                  <span className="flex size-9 items-center justify-center rounded-xl bg-[#F6F7F9] text-zinc-800">
                    <Scale className="size-4.5" />
                  </span>
                  <span className="text-[13px] font-bold text-zinc-950">
                    {t("Grievance Support Desk", "Grievance Support Desk")}
                  </span>
                </div>
                <ExternalLink className="size-4 text-zinc-400" />
              </a>
            </div>
          </div>
        </div>
      ) : null}

      {/* Config Modals */}
      {settings && hoursModalOpen ? (
        <ShopHoursModal
          open={hoursModalOpen}
          onClose={() => setHoursModalOpen(false)}
          openingTime={settings.openingTime}
          closingTime={settings.closingTime}
          weeklyOff={settings.weeklyOff}
          onSave={async (patchData) => {
            await patch(patchData, "Store operating hours updated");
          }}
        />
      ) : null}

      {settings && coverageModalOpen ? (
        <ShopCoverageModal
          open={coverageModalOpen}
          onClose={() => setCoverageModalOpen(false)}
          pickupRadiusKm={settings.pickupRadiusKm}
          deliveryRadiusKm={settings.deliveryRadiusKm || 10}
          servicePincodes={settings.servicePincodes || []}
          sectors={settings.sectors || []}
          city={getCachedPartnerProfile()?.city || ""}
          onSave={async (patchData) => {
            await patch(patchData, "Coverage radius and pincodes updated");
          }}
        />
      ) : null}

      {settings && capacityModalOpen ? (
        <ShopCapacityModal
          open={capacityModalOpen}
          onClose={() => setCapacityModalOpen(false)}
          dailyOrderCap={settings.dailyOrderCap}
          onSave={async (patchData) => {
            await patch(patchData, "Daily order capacity updated");
          }}
        />
      ) : null}

      <Toaster />
    </PartnerLayout>
  );
}

import { useNavigate } from "@tanstack/react-router";
import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  ChevronRight,
  Clock3,
  CreditCard,
  ExternalLink,
  FileText,
  Globe,
  Laptop,
  Pencil,
  RefreshCw,
  Scale,
  ShieldCheck,
  Sliders,
  Smartphone,
  Timer,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { Toaster } from "@/shared/ui/sonner";
import { PartnerLayout } from "../components/layout/PartnerLayout";
import { PartnerListSkeleton } from "../components/PartnerSkeletons";
import { usePartnerResource } from "../hooks/use-partner-resource";
import { partnerRoutes } from "../navigation/partner-routes";
import {
  closePartnerAccount,
  fetchBusinessSettings,
  fetchPartnerSecuritySessions,
  revokeOtherPartnerSessions,
  updateBusinessSettings,
  type PartnerSessionItem,
} from "@/api/partner/partner-profile-api";
import type { BusinessSettings } from "@/shared/types/partner";
import { ShopCapacityModal } from "../components/shop/ShopCapacityModal";

function formatSessionTimestamp(raw?: string | null): string {
  if (!raw) return "Active now";
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return "Active now";
  const diffSec = Math.max(0, Math.floor((Date.now() - parsed.getTime()) / 1000));
  if (diffSec < 60) return "Just now";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  return parsed.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function DeviceTypeIcon({ os }: { os?: string }) {
  const lower = (os || "").toLowerCase();
  if (lower.includes("android") || lower.includes("ios") || lower.includes("mobile")) {
    return <Smartphone className="size-4.5" />;
  }
  return <Laptop className="size-4.5" />;
}

/** Crisp, high-contrast switch toggle for unified settings rows. */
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
        if (disabled) return;
        onChange(!checked);
      }}
      className={`relative inline-flex h-6.5 w-11.5 shrink-0 items-center rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-zinc-900/20 ${
        disabled
          ? "cursor-not-allowed bg-zinc-200 opacity-60"
          : checked
            ? "cursor-pointer bg-emerald-600"
            : "cursor-pointer bg-zinc-300 hover:bg-zinc-400"
      }`}
    >
      <span
        aria-hidden="true"
        className={`pointer-events-none inline-block size-5 rounded-full bg-white shadow-sm transition-transform duration-200 ${
          checked ? "translate-x-5" : "translate-x-0"
        }`}
      />
    </button>
  );
}

export function BusinessSettingsScreen() {
  const navigate = useNavigate();
  const { data: settings, setData, reload: reloadSettings } = usePartnerResource(fetchBusinessSettings);

  const [capacityModalOpen, setCapacityModalOpen] = useState(false);
  const [devicesModalOpen, setDevicesModalOpen] = useState(false);
  const [legalModalOpen, setLegalModalOpen] = useState(false);
  const [closeAccountOpen, setCloseAccountOpen] = useState(false);

  const [sessions, setSessions] = useState<PartnerSessionItem[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [revokingOthers, setRevokingOthers] = useState(false);
  const [refreshingAll, setRefreshingAll] = useState(false);

  const [closing, setClosing] = useState(false);
  const [panInput, setPanInput] = useState("");
  const [dobInput, setDobInput] = useState("");
  const [closureReason, setClosureReason] = useState("Relocating business / Moving store");
  const [confirmCheck, setConfirmCheck] = useState(false);
  const [closureError, setClosureError] = useState<string | null>(null);

  const loadSessions = useCallback(async () => {
    setSessionsLoading(true);
    try {
      const resp = await fetchPartnerSecuritySessions();
      if (resp?.sessions) {
        setSessions(resp.sessions);
      }
    } catch {
      // keep existing state on transient error
    } finally {
      setSessionsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  const handleRefreshAll = async () => {
    setRefreshingAll(true);
    try {
      await Promise.all([reloadSettings(), loadSessions()]);
      toast.success("Settings synced with server");
    } finally {
      setRefreshingAll(false);
    }
  };

  const handleRevokeOtherSessions = async () => {
    setRevokingOthers(true);
    try {
      const res = await revokeOtherPartnerSessions();
      toast.success(res?.message || "All other active device sessions logged out.");
      await loadSessions();
    } catch (err: any) {
      toast.error(err?.message || "Failed to log out other devices.");
    } finally {
      setRevokingOthers(false);
    }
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
      setClosureError("Please check the confirmation box before proceeding.");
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
      }, 600);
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

  const patch = async (next: Partial<BusinessSettings>, message: string) => {
    if (!settings) return;
    const nextSettings = { ...settings, ...next };
    if (next.manualOverride === false) {
      nextSettings.manualOverride = false;
      nextSettings.manualOverrideAction = null;
    }
    setData(nextSettings);

    try {
      const res = await updateBusinessSettings(next);
      if (res.settings) {
        setData(res.settings);
      }
      toast.success(message);
    } catch {
      toast.error("Failed to save setting");
      void reloadSettings();
    }
  };

  const handleGoBack = () => {
    if (window.history.length > 1) {
      window.history.back();
    } else {
      void navigate({ to: partnerRoutes.profile });
    }
  };

  const currentSession = sessions.find((s) => s.isCurrent) || sessions[0] || null;
  const otherSessions = sessions.filter((s) => s !== currentSession);

  return (
    <PartnerLayout
      activeTab="profile"
      hideBottomNav={true}
      title="Store Settings"
      subtitle="Automation rules, daily capacity & account security"
    >
      <div className="min-h-screen bg-[#FAFAFA] pb-20 text-zinc-950">
        {/* Clean Sticky Header */}
        <header className="sticky top-0 md:top-14 z-30 border-b border-zinc-200/80 bg-white/95 backdrop-blur-md">
          <div className="app-header-safe mx-auto flex max-w-4xl items-center justify-between gap-3 px-4 pb-3 md:px-6 md:pt-3.5">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={handleGoBack}
                aria-label="Back"
                className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-zinc-200 bg-white text-zinc-800 hover:bg-zinc-50 active:scale-95 transition-all cursor-pointer"
              >
                <ArrowLeft className="size-4" />
              </button>
              <div className="min-w-0">
                <h1 className="text-base font-bold tracking-tight text-zinc-950 truncate">
                  Store Settings
                </h1>
                <p className="text-[11px] font-medium text-zinc-500 truncate">
                  Automation, capacity &amp; session security
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void handleRefreshAll()}
              disabled={refreshingAll}
              aria-label="Sync settings"
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white hover:bg-zinc-50 px-3 py-1.5 text-xs font-semibold text-zinc-700 active:scale-95 transition-all cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`size-3.5 ${refreshingAll ? "animate-spin text-emerald-600" : ""}`} />
              <span className="hidden sm:inline">Sync</span>
            </button>
          </div>
        </header>

        <div className="mx-auto max-w-4xl space-y-6 px-4 pt-5 md:px-6">
          {!settings ? (
            <PartnerListSkeleton />
          ) : (
            <>
              {/* Manual Override Notice (only when schedule auto-engine is overridden offline) */}
              {settings.manualOverride && settings.manualOverrideAction === "offline" && (
                <div className="rounded-2xl border border-amber-200 bg-amber-50/90 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-amber-950">
                      Store Auto-Schedule Paused (Manual Hold)
                    </p>
                    <p className="text-[11px] font-medium text-amber-800 mt-0.5 leading-relaxed">
                      Your store will stay offline until you manually go Live or resume your automatic schedule ({settings.openingTime} – {settings.closingTime}).
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void patch({ manualOverride: false }, "Auto schedule resumed")}
                    className="shrink-0 rounded-xl bg-amber-600 hover:bg-amber-700 px-3.5 py-2 text-xs font-bold text-white active:scale-95 transition-all cursor-pointer"
                  >
                    Resume Auto
                  </button>
                </div>
              )}

              {/* Section 1: Store Automation & Capacity */}
              <section className="space-y-2.5">
                <div className="px-0.5">
                  <h2 className="text-[11px] font-bold uppercase tracking-wider text-zinc-500">
                    Automation &amp; Fulfillment
                  </h2>
                </div>

                <div className="rounded-2xl border border-zinc-200 bg-white divide-y divide-zinc-100 overflow-hidden shadow-2xs">
                  {/* Auto Online & Offline Schedule */}
                  <div
                    onClick={() =>
                      void patch(
                        { autoScheduleEnabled: !(settings.autoScheduleEnabled ?? true) },
                        !(settings.autoScheduleEnabled ?? true)
                          ? "Auto store schedule enabled"
                          : "Auto store schedule disabled"
                      )
                    }
                    className="flex items-center justify-between gap-4 p-4 hover:bg-zinc-50/70 transition-colors cursor-pointer"
                  >
                    <div className="flex items-start gap-3.5 min-w-0">
                      <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-indigo-100 bg-indigo-50 text-indigo-600">
                        <Clock3 className="size-4.5" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-bold text-zinc-950">Auto Online &amp; Offline</p>
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                              (settings.autoScheduleEnabled ?? true)
                                ? "border-indigo-200 bg-indigo-50 text-indigo-700"
                                : "border-zinc-200 bg-zinc-100 text-zinc-600"
                            }`}
                          >
                            {(settings.autoScheduleEnabled ?? true) ? "Active" : "Manual Only"}
                          </span>
                        </div>
                        <p className="text-xs font-medium text-zinc-500 mt-0.5">
                          {(settings.autoScheduleEnabled ?? true)
                            ? `Follows your ${settings.openingTime} – ${settings.closingTime} opening window`
                            : "Manual control only — store will not auto-open or auto-close"}
                        </p>
                      </div>
                    </div>

                    <SwitchToggle
                      label="Auto Online & Offline"
                      checked={settings.autoScheduleEnabled ?? true}
                      onChange={(next) =>
                        void patch(
                          { autoScheduleEnabled: next },
                          next ? "Auto store schedule enabled" : "Auto store schedule disabled"
                        )
                      }
                    />
                  </div>

                  {/* Auto-Accept Orders (Disabled · Coming Soon) */}
                  <div
                    aria-disabled="true"
                    className="flex items-center justify-between gap-4 p-4 bg-zinc-50/40 select-none"
                  >
                    <div className="flex items-start gap-3.5 min-w-0 opacity-75">
                      <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-zinc-200 bg-zinc-100 text-zinc-500">
                        <Zap className="size-4.5" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-bold text-zinc-700">Auto-Accept Orders</p>
                          <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                            Coming Soon
                          </span>
                        </div>
                        <p className="text-xs font-medium text-zinc-500 mt-0.5">
                          Hands-free automatic acceptance for regular slots
                        </p>
                      </div>
                    </div>

                    <SwitchToggle
                      label="Auto-Accept Orders (Coming Soon)"
                      checked={false}
                      disabled={true}
                      onChange={() => undefined}
                    />
                  </div>

                  {/* Express Delivery (12h) */}
                  <div
                    onClick={() =>
                      void patch(
                        { expressDelivery: !settings.expressDelivery },
                        !settings.expressDelivery
                          ? "12-hour Express Delivery enabled"
                          : "Express Delivery paused"
                      )
                    }
                    className="flex items-center justify-between gap-4 p-4 hover:bg-zinc-50/70 transition-colors cursor-pointer"
                  >
                    <div className="flex items-start gap-3.5 min-w-0">
                      <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-purple-100 bg-purple-50 text-purple-600">
                        <Timer className="size-4.5" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-zinc-950">Express Delivery (12h)</p>
                        <p className="text-xs font-medium text-zinc-500 mt-0.5">
                          Accept priority rush bookings with 12-hour SLA
                        </p>
                      </div>
                    </div>

                    <SwitchToggle
                      label="Express Delivery"
                      checked={Boolean(settings.expressDelivery)}
                      onChange={(next) =>
                        void patch(
                          { expressDelivery: next },
                          next ? "12-hour Express Delivery enabled" : "Express Delivery paused"
                        )
                      }
                    />
                  </div>

                  {/* Daily Order Capacity */}
                  <div
                    onClick={() => setCapacityModalOpen(true)}
                    className="flex items-center justify-between gap-4 p-4 hover:bg-zinc-50/70 transition-colors cursor-pointer"
                  >
                    <div className="flex items-start gap-3.5 min-w-0">
                      <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-sky-100 bg-sky-50 text-sky-600">
                        <Sliders className="size-4.5" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className="text-sm font-bold text-zinc-950">Daily Order Cap</p>
                          <Pencil className="size-3 text-zinc-400" />
                        </div>
                        <p className="text-xs font-medium text-zinc-500 mt-0.5">
                          Maximum bookings accepted per day before overflow
                        </p>
                      </div>
                    </div>

                    <span className="shrink-0 rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-1.5 text-xs font-bold text-zinc-900 tabular-nums">
                      {settings.dailyOrderCap || 50} / day
                    </span>
                  </div>

                  {/* Background Permissions & Battery Setup */}
                  <div
                    onClick={() =>
                      navigate({ to: partnerRoutes.permissions, search: { manage: "true" } as any })
                    }
                    className="flex items-center justify-between gap-4 p-4 hover:bg-zinc-50/70 transition-colors cursor-pointer"
                  >
                    <div className="flex items-start gap-3.5 min-w-0">
                      <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-emerald-100 bg-emerald-50 text-emerald-700">
                        <ShieldCheck className="size-4.5" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-zinc-950">
                          Background Alerts &amp; Permissions
                        </p>
                        <p className="text-xs font-medium text-zinc-500 mt-0.5">
                          Battery optimization, lockscreen wakeup &amp; ringtone permissions
                        </p>
                      </div>
                    </div>

                    <ChevronRight className="size-4 text-zinc-400 shrink-0" />
                  </div>
                </div>
              </section>

              {/* Section 2: Security & Logged-in Devices (Classic Clean Card) */}
              <section className="space-y-2.5">
                <div className="flex items-center justify-between px-0.5">
                  <h2 className="text-[11px] font-bold uppercase tracking-wider text-zinc-500">
                    Security &amp; Login Devices
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      setDevicesModalOpen(true);
                      void loadSessions();
                    }}
                    className="text-[11px] font-bold text-zinc-700 hover:text-zinc-950 cursor-pointer"
                  >
                    Manage all ({sessions.length || 1}) →
                  </button>
                </div>

                <div className="rounded-2xl border border-zinc-200 bg-white p-4 sm:p-5 space-y-4 shadow-2xs">
                  {/* Current Device Highlight Row */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-3.5">
                    <div className="flex items-start sm:items-center gap-3 min-w-0">
                      <div className="relative flex size-10 shrink-0 items-center justify-center rounded-xl border border-emerald-200 bg-white text-emerald-700">
                        <DeviceTypeIcon os={currentSession?.os} />
                        <span className="absolute -top-1 -right-1 flex size-2.5">
                          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                          <span className="relative inline-flex size-2.5 rounded-full bg-emerald-500" />
                        </span>
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-bold text-zinc-950 truncate">
                            {sessionsLoading && !currentSession
                              ? "Detecting terminal..."
                              : currentSession?.deviceName || "Current Terminal"}
                          </p>
                          <span className="rounded-full border border-emerald-200 bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                            This Device
                          </span>
                        </div>
                        <p className="text-xs font-medium text-zinc-600 mt-0.5 tabular-nums truncate">
                          {currentSession?.browser || "QuickPress Console"} · IP {currentSession?.ipAddress || "Active"} ·{" "}
                          {formatSessionTimestamp(currentSession?.lastActive)}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setDevicesModalOpen(true);
                        void loadSessions();
                      }}
                      className="shrink-0 inline-flex items-center justify-center gap-1.5 rounded-xl border border-zinc-200 bg-white hover:bg-zinc-50 px-3.5 py-2 text-xs font-bold text-zinc-800 active:scale-95 transition-all cursor-pointer"
                    >
                      <Smartphone className="size-3.5 text-zinc-600" />
                      <span>
                        {sessions.length > 1
                          ? `${sessions.length} Active Devices`
                          : "1 Active Device"}
                      </span>
                    </button>
                  </div>

                  {/* Quick Summary / Revoke Bar */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-1 border-t border-zinc-100">
                    <p className="text-xs font-medium text-zinc-500">
                      {otherSessions.length > 0
                        ? `${otherSessions.length} other ${otherSessions.length === 1 ? "device is" : "devices are"} signed in to this store.`
                        : "Only this device is currently signed in to your partner account."}
                    </p>

                    {otherSessions.length > 0 ? (
                      <button
                        type="button"
                        onClick={handleRevokeOtherSessions}
                        disabled={revokingOthers}
                        className="shrink-0 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 px-3 py-1.5 text-xs font-bold text-rose-700 active:scale-95 transition-all cursor-pointer disabled:opacity-50"
                      >
                        {revokingOthers ? "Logging out..." : "Log Out Other Devices"}
                      </button>
                    ) : null}
                  </div>
                </div>
              </section>

              {/* Section 3: Policies & Account Management */}
              <section className="space-y-2.5">
                <div className="px-0.5">
                  <h2 className="text-[11px] font-bold uppercase tracking-wider text-zinc-500">
                    Policies &amp; Account
                  </h2>
                </div>

                <div className="rounded-2xl border border-zinc-200 bg-white divide-y divide-zinc-100 overflow-hidden shadow-2xs">
                  <button
                    type="button"
                    onClick={() => setLegalModalOpen(true)}
                    className="w-full flex items-center justify-between gap-4 p-4 hover:bg-zinc-50/70 transition-colors text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-zinc-200 bg-zinc-50 text-zinc-700">
                        <Scale className="size-4.5" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-zinc-950">Legal &amp; Merchant Policies</p>
                        <p className="text-xs font-medium text-zinc-500 truncate">
                          Privacy policy, merchant SLA, settlements &amp; grievance desk
                        </p>
                      </div>
                    </div>
                    <ChevronRight className="size-4 text-zinc-400 shrink-0" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setCloseAccountOpen(true)}
                    className="w-full flex items-center justify-between gap-4 p-4 hover:bg-rose-50/50 transition-colors text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-rose-200 bg-rose-50 text-rose-600">
                        <Trash2 className="size-4.5" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-rose-700">Close Store Account</p>
                        <p className="text-xs font-medium text-zinc-500 truncate">
                          De-list outlet after PAN &amp; DOB identity verification
                        </p>
                      </div>
                    </div>
                    <ChevronRight className="size-4 text-rose-400 shrink-0" />
                  </button>
                </div>
              </section>
            </>
          )}
        </div>
      </div>

      {/* Modal 1: Login Devices & Session Manager (Upgraded Layout & Design) */}
      {devicesModalOpen ? (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setDevicesModalOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-zinc-950/60 backdrop-blur-xs p-0 sm:p-4 animate-in fade-in duration-150"
        >
          <div className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl bg-white p-5 sm:p-6 shadow-2xl border border-zinc-200 text-left space-y-5 max-h-[88vh] overflow-y-auto animate-in slide-in-from-bottom-4 sm:zoom-in-95 duration-200">
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-zinc-100">
              <div className="flex items-center gap-3 min-w-0">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-zinc-200 bg-zinc-50 text-zinc-800">
                  <Smartphone className="size-5" />
                </span>
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-zinc-950">Login Devices &amp; Sessions</h3>
                  <p className="text-xs font-medium text-zinc-500">
                    Manage active consoles, mobile apps &amp; browsers
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => void loadSessions()}
                  disabled={sessionsLoading}
                  aria-label="Refresh devices"
                  className="flex size-8 items-center justify-center rounded-lg border border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`size-3.5 ${sessionsLoading ? "animate-spin" : ""}`} />
                </button>
                <button
                  type="button"
                  onClick={() => setDevicesModalOpen(false)}
                  aria-label="Close"
                  className="flex size-8 items-center justify-center rounded-lg border border-zinc-200 bg-white text-zinc-500 hover:bg-zinc-50 hover:text-zinc-900 cursor-pointer"
                >
                  <X className="size-4" />
                </button>
              </div>
            </div>

            {/* Active Session */}
            <div className="space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                Current Session
              </p>
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/40 p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="relative flex size-10 shrink-0 items-center justify-center rounded-xl border border-emerald-200 bg-white text-emerald-700">
                      <DeviceTypeIcon os={currentSession?.os} />
                      <span className="absolute -top-1 -right-1 flex size-2.5 rounded-full bg-emerald-500 ring-2 ring-white" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-zinc-950 truncate">
                        {currentSession?.deviceName || "QuickPress Counter Terminal"}
                      </p>
                      <p className="text-xs font-medium text-zinc-600 truncate">
                        {currentSession?.browser || "QuickPress Console"}
                      </p>
                    </div>
                  </div>
                  <span className="shrink-0 rounded-full border border-emerald-200 bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800">
                    Active Now
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 pt-2.5 border-t border-emerald-200/60 text-[11px]">
                  <div>
                    <p className="text-zinc-500 font-medium">Platform</p>
                    <p className="font-bold text-zinc-900 truncate">{currentSession?.os || "Web"}</p>
                  </div>
                  <div>
                    <p className="text-zinc-500 font-medium">IP Address</p>
                    <p className="font-bold text-zinc-900 tabular-nums truncate">
                      {currentSession?.ipAddress || "Active"}
                    </p>
                  </div>
                  <div>
                    <p className="text-zinc-500 font-medium">Last Active</p>
                    <p className="font-bold text-zinc-900 tabular-nums">
                      {formatSessionTimestamp(currentSession?.lastActive)}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* Other Active Devices */}
            <div className="space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                Other Active Devices ({otherSessions.length})
              </p>

              {otherSessions.length > 0 ? (
                <div className="space-y-2 max-h-56 overflow-y-auto pr-0.5">
                  {otherSessions.map((s, idx) => (
                    <div
                      key={s.id || idx}
                      className="flex items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-zinc-50/70 p-3.5"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-zinc-200 bg-white text-zinc-700">
                          <DeviceTypeIcon os={s.os} />
                        </span>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-zinc-950 truncate">
                            {s.deviceName || "Merchant Terminal"}
                          </p>
                          <p className="text-[11px] font-medium text-zinc-500 truncate tabular-nums">
                            {s.browser || "Browser"} · IP {s.ipAddress || "Unknown"} ·{" "}
                            {formatSessionTimestamp(s.lastActive)}
                          </p>
                        </div>
                      </div>
                      <span className="shrink-0 rounded-full border border-zinc-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-zinc-600">
                        Active
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="rounded-2xl border border-dashed border-zinc-200 bg-zinc-50/60 p-5 text-center">
                  <Globe className="mx-auto size-5 text-zinc-400" />
                  <p className="mt-1.5 text-xs font-bold text-zinc-800">No other devices logged in</p>
                  <p className="text-[11px] font-medium text-zinc-500 mt-0.5">
                    Only this terminal currently holds an active session.
                  </p>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={handleRevokeOtherSessions}
              disabled={revokingOthers || otherSessions.length === 0}
              className="w-full h-11 rounded-xl border border-rose-200 bg-rose-50 text-xs font-bold text-rose-700 hover:bg-rose-100 active:scale-[0.99] transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              {revokingOthers ? "Logging out other devices..." : "Log Out All Other Devices"}
            </button>
          </div>
        </div>
      ) : null}

      {/* Modal 2: Legal & Merchant Policies */}
      {legalModalOpen ? (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setLegalModalOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-zinc-950/60 backdrop-blur-xs p-0 sm:p-4 animate-in fade-in duration-150"
        >
          <div className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl bg-white p-5 sm:p-6 shadow-2xl border border-zinc-200 text-left space-y-4 max-h-[88vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-zinc-100">
              <div className="flex items-center gap-3">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-zinc-200 bg-zinc-50 text-zinc-800">
                  <Scale className="size-5" />
                </span>
                <div>
                  <h3 className="text-base font-bold text-zinc-950">Legal &amp; Privacy</h3>
                  <p className="text-xs font-medium text-zinc-500">
                    Merchant protection &amp; statutory compliance
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setLegalModalOpen(false)}
                className="flex size-8 items-center justify-center rounded-lg border border-zinc-200 bg-white text-zinc-500 hover:text-zinc-900 cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="rounded-2xl border border-zinc-200 bg-white overflow-hidden divide-y divide-zinc-100">
              <a
                href="https://withquickpress.com/#privacy"
                target="_blank"
                rel="noreferrer"
                className="flex items-center justify-between p-4 gap-3 hover:bg-zinc-50 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                    <ShieldCheck className="size-4.5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-zinc-950">Privacy Policy</p>
                    <p className="text-[11px] font-medium text-zinc-500 truncate">
                      Partner data protection &amp; DPDP compliance
                    </p>
                  </div>
                </div>
                <ExternalLink className="size-4 text-zinc-400 shrink-0" />
              </a>

              <a
                href="https://withquickpress.com/#terms"
                target="_blank"
                rel="noreferrer"
                className="flex items-center justify-between p-4 gap-3 hover:bg-zinc-50 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
                    <FileText className="size-4.5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-zinc-950">Terms &amp; Merchant SLA</p>
                    <p className="text-[11px] font-medium text-zinc-500 truncate">
                      Order turnaround &amp; service standards
                    </p>
                  </div>
                </div>
                <ExternalLink className="size-4 text-zinc-400 shrink-0" />
              </a>

              <div className="flex items-center justify-between p-4 gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-purple-50 text-purple-700">
                    <CreditCard className="size-4.5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-zinc-950">Settlement Policy</p>
                    <p className="text-[11px] font-medium text-zinc-500 truncate">
                      Automated bank settlements &amp; GST ledgers
                    </p>
                  </div>
                </div>
                <span className="shrink-0 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700">
                  Active
                </span>
              </div>

              <a
                href="mailto:official.quickpress@gmail.com?subject=Partner%20Grievance%20Redressal"
                className="flex items-center justify-between p-4 gap-3 hover:bg-zinc-50 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
                    <Scale className="size-4.5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-zinc-950">Grievance Desk</p>
                    <p className="text-[11px] font-medium text-zinc-500 truncate">
                      official.quickpress@gmail.com
                    </p>
                  </div>
                </div>
                <ExternalLink className="size-4 text-zinc-400 shrink-0" />
              </a>
            </div>
          </div>
        </div>
      ) : null}

      {/* Modal 3: Account Closure Confirmation Dialog (Strict PAN & DOB) */}
      {closeAccountOpen ? (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget && !closing) {
              setCloseAccountOpen(false);
              setClosureError(null);
            }
          }}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-zinc-950/60 backdrop-blur-xs p-0 sm:p-4 animate-in fade-in duration-150"
        >
          <div className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl bg-white p-5 sm:p-6 shadow-2xl border border-zinc-200 text-left space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-rose-600">
                  <Trash2 className="size-5" />
                </span>
                <div>
                  <h3 className="text-base font-bold text-zinc-950">Close Store Account</h3>
                  <p className="text-xs font-medium text-zinc-500 mt-0.5">
                    Permanently de-list your store after KYC identity verification.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setCloseAccountOpen(false);
                  setClosureError(null);
                }}
                disabled={closing}
                className="flex size-8 items-center justify-center rounded-lg border border-zinc-200 text-zinc-500 hover:text-zinc-900 cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="p-3.5 rounded-xl bg-zinc-50 border border-zinc-200 text-[11px] font-medium text-zinc-600 leading-relaxed">
              <strong>Security Verification:</strong> Verify your registered{" "}
              <strong>Business PAN Card</strong> and <strong>Owner Date of Birth (DOB)</strong>.
              Active orders must be completed or settled first.
            </div>

            {closureError ? (
              <div className="flex items-start gap-2.5 p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-700">
                <AlertCircle className="size-4 shrink-0 mt-0.5" />
                <div className="flex-1 leading-snug">{closureError}</div>
              </div>
            ) : null}

            <div className="space-y-3.5">
              <div className="space-y-1">
                <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-600">
                  Registered Business PAN *
                </label>
                <div className="relative">
                  <CreditCard className="absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-zinc-400" />
                  <input
                    type="text"
                    maxLength={10}
                    value={panInput}
                    onChange={(e) => {
                      setPanInput(e.target.value.toUpperCase());
                      if (closureError) setClosureError(null);
                    }}
                    placeholder="ABCDE1234F"
                    className="w-full h-10.5 pl-10 pr-3.5 rounded-xl border border-zinc-200 bg-white text-xs font-mono font-bold tracking-wider text-zinc-950 focus:border-zinc-900 focus:outline-none uppercase"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-600">
                  Owner Date of Birth *
                </label>
                <div className="relative">
                  <Calendar className="absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-zinc-400" />
                  <input
                    type="date"
                    value={dobInput}
                    onChange={(e) => {
                      setDobInput(e.target.value);
                      if (closureError) setClosureError(null);
                    }}
                    className="w-full h-10.5 pl-10 pr-3.5 rounded-xl border border-zinc-200 bg-white text-xs font-semibold text-zinc-950 focus:border-zinc-900 focus:outline-none cursor-pointer"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-600">
                  Reason for Closure
                </label>
                <select
                  value={closureReason}
                  onChange={(e) => setClosureReason(e.target.value)}
                  className="w-full h-10.5 px-3.5 rounded-xl border border-zinc-200 bg-white text-xs font-semibold text-zinc-950 focus:border-zinc-900 focus:outline-none cursor-pointer"
                >
                  <option value="Relocating business / Moving store">Relocating business / Moving store</option>
                  <option value="Operational hiatus / Taking a break">Operational hiatus / Taking a break</option>
                  <option value="Switching business model">Switching business model</option>
                  <option value="Personal reasons">Personal reasons</option>
                  <option value="Other reasons">Other reasons</option>
                </select>
              </div>

              <label className="flex items-start gap-2.5 p-3 rounded-xl border border-zinc-200 bg-zinc-50/70 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={confirmCheck}
                  onChange={(e) => setConfirmCheck(e.target.checked)}
                  className="size-4 mt-0.5 rounded border-zinc-300 text-rose-600 focus:ring-rose-500 cursor-pointer"
                />
                <span className="text-xs font-medium text-zinc-700 leading-relaxed">
                  I verify that I am the registered store owner and want to permanently close this QuickPress outlet.
                </span>
              </label>
            </div>

            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => {
                  setCloseAccountOpen(false);
                  setClosureError(null);
                }}
                disabled={closing}
                className="flex-1 h-10.5 rounded-xl border border-zinc-200 bg-white text-xs font-bold text-zinc-700 hover:bg-zinc-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleExecuteAccountClosure}
                disabled={closing || !panInput || !dobInput || !confirmCheck}
                className="flex-1 h-10.5 rounded-xl bg-rose-600 text-xs font-bold text-white hover:bg-rose-700 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              >
                {closing ? "Verifying..." : "Verify & Close Store"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Modal 4: Daily Capacity Limit */}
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

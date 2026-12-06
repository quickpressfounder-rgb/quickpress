import React, { useCallback, useState } from "react";
import { Clock, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { usePartnerContext } from "../../context/PartnerContext";
import { useLanguage } from "@/lib/i18n";
import { StoreStatusControlModal } from "./OfflineConfirmModal";

interface PartnerOnlineToggleProps {
  className?: string;
  showScheduleHint?: boolean;
}

/**
 * Unified store online/offline header pill backed by the portal-rendered
 * StoreStatusControlModal in both directions (Online <-> Offline) plus shared live 1s countdown.
 */
export function PartnerOnlineToggle({
  className = "",
  showScheduleHint = false,
}: PartnerOnlineToggleProps) {
  const { t } = useLanguage();
  const { isOnline, pauseMode, countdownLabel, setOnline } = usePartnerContext();
  const [modalMode, setModalMode] = useState<"offline" | "online" | null>(null);
  const [isToggling, setIsToggling] = useState(false);
  const timedCountdown = !isOnline && pauseMode === "timed" ? countdownLabel : null;

  const handleToggleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isToggling) return;
    setModalMode(isOnline ? "offline" : "online");
  };

  const handleCloseModal = useCallback(() => setModalMode(null), []);

  const handleConfirmOffline = (
    reason: string,
    durationMinutes?: number,
    pauseModeChoice?: "timed" | "closing_today" | "manual",
  ) => {
    setIsToggling(true);
    const isTimed = pauseModeChoice === "timed" && Boolean(durationMinutes && durationMinutes > 0);
    void setOnline(false, {
      reason,
      ...(isTimed && durationMinutes !== undefined ? { durationMinutes } : {}),
      pauseMode: isTimed ? "timed" : (pauseModeChoice ?? "manual"),
    });

    setModalMode(null);
    toast.warning(`${t("Store paused:", "Store paused:")} ${t(reason, reason)}`, {
      description: isTimed
        ? t(
            "Stays offline for {minutes} minutes, then auto-resumes.",
            { minutes: durationMinutes ?? 0 },
            "Stays offline for {minutes} minutes, then auto-resumes."
          )
        : t("Stays offline until you switch Live.", "Stays offline until you switch Live."),
    });
    window.setTimeout(() => setIsToggling(false), 250);
  };

  const handleConfirmOnline = () => {
    setIsToggling(true);
    void setOnline(true);
    setModalMode(null);
    toast.success(
      t(
        "Store is now LIVE — ready to receive laundry orders",
        "Store is now LIVE — ready to receive laundry orders"
      )
    );
    window.setTimeout(() => setIsToggling(false), 250);
  };

  return (
    <div className={`inline-flex items-center gap-2 ${className}`}>
      <button
        type="button"
        role="switch"
        aria-checked={isOnline}
        disabled={isToggling}
        onClick={handleToggleClick}
        title={
          isOnline
            ? t("Click to switch store offline", "Click to switch store offline")
            : t("Click to switch store online", "Click to switch store online")
        }
        className={`inline-flex items-center gap-2 rounded-full border pl-2 pr-2.5 py-1 text-xs font-bold transition-all active:scale-95 cursor-pointer select-none ${isOnline
          ? "border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100/80"
          : "border-zinc-300 bg-zinc-100 text-zinc-700 hover:bg-zinc-200/70"
          }`}
      >
        <span
          className={`relative inline-flex h-4.5 w-8 shrink-0 items-center rounded-full p-0.5 transition-colors duration-200 ${isOnline ? "bg-emerald-600" : "bg-zinc-400"
            }`}
        >
          <span
            className={`flex size-3.5 items-center justify-center rounded-full bg-white shadow-xs transition-transform duration-200 ${isOnline ? "translate-x-3.5" : "translate-x-0"
              }`}
          >
            {isToggling ? <Loader2 className="size-2.5 animate-spin text-zinc-500" /> : null}
          </span>
        </span>
        <span className="tracking-tight">
          {isOnline ? t("Online", "Online") : t("Offline", "Offline")}
        </span>
        {showScheduleHint && timedCountdown ? (
          <span className="inline-flex items-center gap-0.5 rounded-full bg-white px-1.5 py-0.5 text-[10px] font-bold text-rose-700 border border-rose-200 tabular-nums">
            <Clock className="size-2.5" />
            {timedCountdown}
          </span>
        ) : null}
      </button>

      <StoreStatusControlModal
        isOpen={modalMode !== null}
        mode={modalMode || (isOnline ? "offline" : "online")}
        isLoading={isToggling}
        onClose={handleCloseModal}
        onConfirmOffline={handleConfirmOffline}
        onConfirmOnline={handleConfirmOnline}
      />
    </div>
  );
}

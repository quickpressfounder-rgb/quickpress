import React, { useEffect, useState } from "react";
import { Clock, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { usePartnerContext } from "../../context/PartnerContext";
import { StoreStatusControlModal } from "./OfflineConfirmModal";

interface PartnerOnlineToggleProps {
  className?: string;
  showScheduleHint?: boolean;
}

function formatRemainingCountdown(targetIso: string | null): string | null {
  if (!targetIso) return null;
  const diffMs = new Date(targetIso).getTime() - Date.now();
  if (!Number.isFinite(diffMs) || diffMs <= 0) return null;
  const mins = Math.ceil(diffMs / 60000);
  return `${mins}m`;
}

/**
 * Unified store online/offline header pill backed by the portal-rendered
 * StoreStatusControlModal in both directions (Online <-> Offline) plus server-synced timed auto-resume.
 */
export function PartnerOnlineToggle({
  className = "",
  showScheduleHint = false,
}: PartnerOnlineToggleProps) {
  const { isOnline, pauseMode, autoResumeAt, setOnline } = usePartnerContext();
  const [modalMode, setModalMode] = useState<"offline" | "online" | null>(null);
  const [isToggling, setIsToggling] = useState(false);
  const activeTimedResumeAt = !isOnline && pauseMode === "timed" ? autoResumeAt : null;
  const [countdownLabel, setCountdownLabel] = useState<string | null>(() =>
    formatRemainingCountdown(activeTimedResumeAt)
  );

  // Sync & auto-resume ONLY when a valid server-synced timed break expires
  useEffect(() => {
    if (isOnline || !activeTimedResumeAt) {
      setCountdownLabel(null);
      return;
    }

    const tick = () => {
      const targetMs = new Date(activeTimedResumeAt).getTime();
      if (!Number.isFinite(targetMs)) {
        setCountdownLabel(null);
        return;
      }
      const nextLabel = formatRemainingCountdown(activeTimedResumeAt);
      if (!nextLabel && Date.now() >= targetMs) {
        setCountdownLabel(null);
        void setOnline(true);
        toast.success("Scheduled break ended — Store is back LIVE");
        return;
      }
      setCountdownLabel(nextLabel);
    };

    tick();
    const id = window.setInterval(tick, 15000);
    return () => window.clearInterval(id);
  }, [isOnline, activeTimedResumeAt, setOnline]);

  const handleToggleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isToggling) return;
    setModalMode(isOnline ? "offline" : "online");
  };

  const handleConfirmOffline = (
    reason: string,
    durationMinutes?: number,
    pauseModeChoice?: "timed" | "closing_today" | "manual",
  ) => {
    setIsToggling(true);
    void setOnline(false, {
      reason,
      durationMinutes,
      pauseMode: durationMinutes ? "timed" : (pauseModeChoice ?? "manual"),
    });

    if (durationMinutes && durationMinutes > 0) {
      setCountdownLabel(`${durationMinutes}m`);
    } else {
      setCountdownLabel(null);
    }

    setModalMode(null);
    toast.warning(`Store paused: ${reason}`, {
      description: durationMinutes
        ? `Stays offline for ${durationMinutes} minutes, then auto-resumes.`
        : "Stays offline until you switch Live.",
    });
    window.setTimeout(() => setIsToggling(false), 250);
  };

  const handleConfirmOnline = () => {
    setIsToggling(true);
    void setOnline(true);
    setCountdownLabel(null);
    setModalMode(null);
    toast.success("Store is now LIVE — ready to receive laundry orders");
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
        title={isOnline ? "Click to switch store offline" : "Click to switch store online"}
        className={`inline-flex items-center gap-2 rounded-full border pl-2 pr-2.5 py-1 text-xs font-bold transition-all active:scale-95 cursor-pointer select-none ${
          isOnline
            ? "border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100/80"
            : "border-zinc-300 bg-zinc-100 text-zinc-700 hover:bg-zinc-200/70"
        }`}
      >
        <span
          className={`relative inline-flex h-4.5 w-8 shrink-0 items-center rounded-full p-0.5 transition-colors duration-200 ${
            isOnline ? "bg-emerald-600" : "bg-zinc-400"
          }`}
        >
          <span
            className={`flex size-3.5 items-center justify-center rounded-full bg-white shadow-xs transition-transform duration-200 ${
              isOnline ? "translate-x-3.5" : "translate-x-0"
            }`}
          >
            {isToggling ? <Loader2 className="size-2.5 animate-spin text-zinc-500" /> : null}
          </span>
        </span>
        <span className="tracking-tight">
          {isOnline ? "Online" : "Offline"}
        </span>
        {showScheduleHint && !isOnline && countdownLabel ? (
          <span className="inline-flex items-center gap-0.5 rounded-full bg-white px-1.5 py-0.5 text-[10px] font-semibold text-rose-700 border border-rose-200 tabular-nums">
            <Clock className="size-2.5" />
            {countdownLabel}
          </span>
        ) : null}
      </button>

      <StoreStatusControlModal
        isOpen={modalMode !== null}
        mode={modalMode || (isOnline ? "offline" : "online")}
        isLoading={isToggling}
        onClose={() => setModalMode(null)}
        onConfirmOffline={handleConfirmOffline}
        onConfirmOnline={handleConfirmOnline}
      />
    </div>
  );
}

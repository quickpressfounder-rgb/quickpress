import React, { useEffect, useState } from "react";
import { X, ShieldCheck, Info, IndianRupee, Loader2, RefreshCw } from "lucide-react";
import { triggerHaptic } from "../../lib/captain-audio";
import { useLanguage } from "../../lib/i18n";
import { fetchRiderRateCard, type RiderRateCard } from "../../api/rider/rider-dashboard-api";

interface CaptainRateCardModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const CaptainRateCardModal: React.FC<CaptainRateCardModalProps> = ({
  isOpen,
  onClose,
}) => {
  const { t } = useLanguage();
  const [rateCard, setRateCard] = useState<RiderRateCard | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadRateCard = () => {
    setLoading(true);
    setError(null);
    fetchRiderRateCard()
      .then((res) => setRateCard(res))
      .catch((err: any) => setError(err?.message || t("Could not load rate card")))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    if (isOpen) {
      loadRateCard();
    }
  }, [isOpen]);

  // Safe Native Android Back Button Interception
  useEffect(() => {
    if (!isOpen) return;

    let cleanup: (() => void) | null = null;
    if (typeof window !== "undefined" && (window as any).Capacitor?.isNativePlatform?.()) {
      import("@capacitor/app")
        .then(({ App }) => {
          App.addListener("backButton", () => {
            triggerHaptic(20);
            onClose();
          })
            .then((h) => {
              cleanup = () => h.remove();
            })
            .catch(() => {});
        })
        .catch(() => {});
    }

    return () => {
      if (cleanup) cleanup();
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs p-0 sm:p-4 select-none animate-in fade-in duration-200"
    >
      <div
        className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200/80 overflow-hidden animate-in slide-in-from-bottom duration-300 max-h-[85vh] flex flex-col text-slate-900 font-sans"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 bg-[#F8F9FA] shrink-0">
          <div className="flex items-center gap-3">
            <div className="flex items-center justify-center size-9 rounded-xl bg-slate-100 text-slate-900 font-black">
              <IndianRupee className="size-5 stroke-[2.2]" />
            </div>
            <div>
              <h2 className="text-base font-black text-slate-950">{t("Captain Rate Card")}</h2>
              <p className="text-[11px] text-slate-500 font-medium">
                {rateCard?.city
                  ? t("{city} Garment Care & Laundry Fleet", { city: rateCard.city })
                  : t("Active Zone Garment Care & Laundry Fleet")}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              triggerHaptic(20);
              onClose();
            }}
            className="flex items-center justify-center size-8.5 rounded-full bg-slate-100 text-slate-700 hover:bg-slate-200 active:scale-90 transition cursor-pointer"
            aria-label={t("Close")}
          >
            <X className="size-4.5 stroke-[2.2]" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-12 gap-2.5 text-slate-500">
              <Loader2 className="size-6 animate-spin text-emerald-600" />
              <p className="text-xs font-bold">{t("Loading live city rate card...")}</p>
            </div>
          ) : error || !rateCard ? (
            <div className="p-4 rounded-2xl border border-red-200 bg-red-50 text-center space-y-2.5">
              <p className="text-xs font-bold text-red-700">{error || t("Rate card unavailable")}</p>
              <button
                type="button"
                onClick={loadRateCard}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-bold cursor-pointer"
              >
                <RefreshCw className="size-3.5" />
                <span>{t("Retry")}</span>
              </button>
            </div>
          ) : (
            <>
              {/* Zero Commission Highlight Banner */}
              <div className="flex items-center gap-3 p-3.5 bg-emerald-50 rounded-2xl border border-emerald-200 text-emerald-950">
                <div className="flex items-center justify-center size-9 rounded-xl bg-emerald-600 text-white shrink-0 font-black">
                  <ShieldCheck className="size-5" />
                </div>
                <div>
                  <p className="text-xs font-black">
                    {t("{pct}% Platform Commission Guarantee", { pct: rateCard.commissionPct })}
                  </p>
                  <p className="text-[11px] text-emerald-800 font-medium">
                    {t("Keep {keep}% of your delivery fares and customer tips directly in your wallet.", {
                      keep: Math.max(0, 100 - rateCard.commissionPct),
                    })}
                  </p>
                </div>
              </div>

              {/* Rate Breakdown Table */}
              <div className="rounded-2xl border border-slate-200/80 overflow-hidden bg-white shadow-2xs divide-y divide-slate-100 text-xs">
                <div className="flex items-center justify-between p-3.5 bg-[#F8F9FA] font-bold text-slate-700">
                  <span>{t("Fare Component")}</span>
                  <span>{t("Rate")}</span>
                </div>
                <div className="flex items-center justify-between p-3.5">
                  <div>
                    <p className="font-bold text-slate-950">
                      {t("Base Fare (First {km} km)", { km: rateCard.baseDistanceKm })}
                    </p>
                    <p className="text-[11px] text-slate-500">{t("Pickup and drop initial allocation")}</p>
                  </div>
                  <span className="font-black text-slate-950 text-sm tabular-nums">
                    ₹{rateCard.baseFare.toFixed(2)}
                  </span>
                </div>
                <div className="flex items-center justify-between p-3.5">
                  <div>
                    <p className="font-bold text-slate-950">{t("Distance Fare")}</p>
                    <p className="text-[11px] text-slate-500">
                      {t("Every km beyond {km} km", { km: rateCard.baseDistanceKm })}
                    </p>
                  </div>
                  <span className="font-black text-slate-950 text-sm tabular-nums">
                    ₹{rateCard.perKmRate.toFixed(2)} / km
                  </span>
                </div>
                <div className="flex items-center justify-between p-3.5">
                  <div>
                    <p className="font-bold text-slate-950">{t("Store / Customer Waiting")}</p>
                    <p className="text-[11px] text-slate-500">
                      {t("Free first {mins} mins, then per min", { mins: rateCard.waitingFreeMinutes })}
                    </p>
                  </div>
                  <span className="font-black text-slate-950 text-sm tabular-nums">
                    ₹{rateCard.waitingPerMinRate.toFixed(2)} / min
                  </span>
                </div>
                <div className="flex items-center justify-between p-3.5">
                  <div>
                    <p className="font-bold text-slate-950">{t("Surge Multiplier")}</p>
                    <p className="text-[11px] text-slate-500">{t("High-demand laundry peak hours")}</p>
                  </div>
                  <span className="font-black text-amber-700 text-sm tabular-nums">
                    {t("Up to {mult}x", { mult: rateCard.maxSurgeMultiplier })}
                  </span>
                </div>
                <div className="flex items-center justify-between p-3.5">
                  <div>
                    <p className="font-bold text-slate-950">{t("Night Delivery Bonus")}</p>
                    <p className="text-[11px] text-slate-500">{rateCard.nightHoursLabel}</p>
                  </div>
                  <span className="font-black text-slate-950 text-sm tabular-nums">
                    +₹{rateCard.nightBonus.toFixed(0)} / {t("order")}
                  </span>
                </div>
              </div>

              {/* Quick Notice */}
              <div className="flex items-start gap-2.5 p-3 rounded-2xl bg-slate-50 border border-slate-200/80 text-[11px] text-slate-700">
                <Info className="size-4 shrink-0 text-slate-600 mt-0.5" />
                <p>{t(rateCard.reimbursementsNote)}</p>
              </div>
            </>
          )}
        </div>

        {/* Soft bottom gradient shadow indicator for scrollable slabs */}
        <div className="relative">
          <div className="pointer-events-none absolute -top-5 inset-x-0 h-5 bg-gradient-to-t from-white to-transparent" />
        </div>

        {/* Footer */}
        <div
          className="p-4 border-t border-slate-100 bg-white shrink-0"
          style={{ paddingBottom: "max(calc(env(safe-area-inset-bottom, 0px) + 16px), 24px)" }}
        >
          <button
            type="button"
            onClick={() => {
              triggerHaptic(20);
              onClose();
            }}
            className="w-full py-3.5 bg-slate-950 hover:bg-slate-900 text-white rounded-full font-black text-sm active:scale-98 transition cursor-pointer shadow-xs"
          >
            {t("Got it, Captain")}
          </button>
        </div>
      </div>
    </div>
  );
};

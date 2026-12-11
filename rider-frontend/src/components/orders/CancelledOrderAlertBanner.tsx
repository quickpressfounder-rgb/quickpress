import React from "react";
import { useLanguage } from "../../lib/i18n";

export interface CancelledOrderAlertInfo {
  orderId: string;
  orderCode: string;
  cancelledBy?: string;
  reason?: string;
  cancelledAt?: string;
}

interface CancelledOrderAlertBannerProps {
  alert: CancelledOrderAlertInfo | null;
  onDismiss: () => void;
}

export const CancelledOrderAlertBanner: React.FC<CancelledOrderAlertBannerProps> = ({
  alert,
  onDismiss,
}) => {
  const { t } = useLanguage();
  if (!alert) return null;

  const actorLabel =
    alert.cancelledBy === "partner"
      ? t("Partner Store")
      : alert.cancelledBy === "admin"
        ? t("Admin")
        : t("Customer");

  return (
    <div
      className="fixed inset-0 z-[1200] flex items-end sm:items-center justify-center bg-slate-950/30 backdrop-blur-[2px] sm:p-4"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="captain-cancel-alert-title"
    >
      <div className="w-full sm:max-w-md bg-white rounded-t-[22px] sm:rounded-[22px] border border-slate-200 px-5 pt-2.5 pb-6 shadow-2xl">
        <div className="mx-auto mb-4 h-1 w-9 rounded-full bg-slate-200 sm:hidden" />

        <div className="flex items-start gap-3.5 mb-4">
          <div className="w-10 h-10 min-w-10 min-h-10 shrink-0 rounded-full bg-red-50 border border-red-200 text-red-600 grid place-items-center">
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
              <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
            </svg>
          </div>
          <div className="min-w-0 flex-1">
            <h2
              id="captain-cancel-alert-title"
              className="text-[16.5px] font-bold tracking-tight text-slate-950 leading-snug"
            >
              {t("Order #{code} Cancelled", { code: alert.orderCode })}
            </h2>
            <p className="mt-1 text-[13px] text-slate-600 leading-relaxed">
              {t("This accepted trip has been cancelled. Do not proceed to the location.")}
            </p>
          </div>
        </div>

        <div className="border-y border-slate-200 py-2.5 mb-4 space-y-2 text-[12.5px]">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-slate-400">{t("Cancelled by")}</span>
            <span className="font-semibold text-slate-900">{actorLabel}</span>
          </div>
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-slate-400">{t("Reason")}</span>
            <span className="font-semibold text-slate-900 text-right">
              {alert.reason || t("Cancelled by customer")}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={onDismiss}
          className="w-full h-11 rounded-xl bg-slate-950 text-white text-[13.5px] font-semibold hover:bg-slate-800 active:scale-[0.985] transition-all cursor-pointer"
        >
          {t("Back to Radar")}
        </button>
      </div>
    </div>
  );
};


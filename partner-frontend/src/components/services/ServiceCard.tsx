import { ChevronRight, Clock3, IndianRupee, Pencil, Tag } from "lucide-react";
import { toast } from "sonner";

import {
  categoryLabel,
  formatTurnaround,
  type ManagedService,
  type ServiceOffer,
} from "../../data/partner-services-mock";
import { useLanguage } from "../../lib/i18n";
import { serviceIcon } from "./service-icons";

/** Clean #F6F7F9 + #0055FF Partner Service & Rate Card item (no extra badge clutter). */
export function ServiceCard({
  service,
  offers = [],
  onToggle,
  onToggleEnabled,
  onEdit,
  onAddOffer,
  onViewDetails,
  onOpenDetails,
}: {
  service: ManagedService;
  offers?: ServiceOffer[];
  index?: number;
  onToggle?: () => void;
  onToggleEnabled?: (id: string) => void;
  onEdit?: () => void;
  onAddOffer?: () => void;
  onViewDetails?: () => void;
  onOpenDetails?: (s: ManagedService) => void;
}) {
  const { t } = useLanguage();
  const Icon = serviceIcon(service.icon);
  const isPending = Boolean(service.pendingApproval || service.approvalStatus === "pending");
  const isRejected = service.approvalStatus === "rejected";

  const handleToggle = () => {
    if (isPending) {
      toast.error(
        t(
          "Yeh service Admin review ke liye pending hai. Approval ke baad hi live hogi!",
          "Yeh service Admin review ke liye pending hai. Approval ke baad hi live hogi!",
        ),
      );
      return;
    }
    if (isRejected) {
      const reason = service.rejectionReason
        ? t(service.rejectionReason, service.rejectionReason)
        : t("Please edit and resubmit.", "Please edit and resubmit.");
      toast.error(
        t(
          "Service Admin ne reject kar di: {reason}",
          { reason },
          `Service Admin ne reject kar di: ${reason}`,
        ),
      );
      return;
    }
    if (onToggle) {
      onToggle();
    } else if (onToggleEnabled) {
      onToggleEnabled(service.id);
    }
  };

  const handleView = () => {
    if (onViewDetails) {
      onViewDetails();
    } else if (onOpenDetails) {
      onOpenDetails(service);
    }
  };

  return (
    <article className="flex flex-col justify-between rounded-[20px] border border-zinc-200/90 bg-white p-4 transition-colors hover:border-zinc-300 select-none">
      <div>
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0 flex-1">
            <span
              className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${
                isPending
                  ? "bg-amber-50 text-amber-700"
                  : isRejected
                    ? "bg-rose-50 text-rose-700"
                    : service.enabled
                      ? "bg-[#F4F7FF] text-[#0055FF]"
                      : "bg-[#F6F7F9] text-zinc-500"
              }`}
            >
              <Icon className="size-4.5" strokeWidth={2.2} />
            </span>

            <div className="min-w-0 flex-1">
              <h3 className="truncate text-[14px] font-extrabold tracking-tight text-zinc-950">
                {t(service.name, service.name)}
              </h3>
              <p className="mt-0.5 flex items-center gap-1.5 text-[11px] font-semibold text-zinc-500 truncate">
                <span>{t(categoryLabel(service.category), categoryLabel(service.category))}</span>
                <span>·</span>
                <Clock3 className="size-3 shrink-0 text-zinc-400" />
                <span>{t(formatTurnaround(service.estimatedHours), formatTurnaround(service.estimatedHours))}</span>
              </p>
            </div>
          </div>

          {/* Clean iOS Switch */}
          <button
            type="button"
            role="switch"
            aria-checked={service.enabled && !isPending && !isRejected}
            aria-label={t("Toggle {name}", { name: service.name }, `Toggle ${service.name}`)}
            onClick={handleToggle}
            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
              isPending
                ? "bg-amber-300 cursor-not-allowed opacity-80"
                : isRejected
                  ? "bg-rose-300 cursor-not-allowed opacity-80"
                  : service.enabled
                    ? "bg-[#0055FF]"
                    : "bg-zinc-300"
            }`}
          >
            <span
              className={`inline-block size-5 transform rounded-full bg-white shadow-xs transition-transform ${
                service.enabled && !isPending && !isRejected ? "translate-x-5.5" : "translate-x-0.5"
              }`}
            />
          </button>
        </div>

        {/* Review status or concise note only when relevant */}
        {isPending ? (
          <p className="mt-2.5 text-[11px] font-bold text-amber-700">
            {t("Pending Admin verification", "Pending Admin verification")}
          </p>
        ) : isRejected ? (
          <p className="mt-2.5 text-[11px] font-bold text-rose-600 line-clamp-2">
            {t("Rejected:", "Rejected:")}{" "}
            {service.rejectionReason || t("Update rate and resubmit.", "Update rate and resubmit.")}
          </p>
        ) : offers[0] ? (
          <p className="mt-2.5 inline-flex items-center gap-1 text-[11px] font-bold text-[#0055FF]">
            <Tag className="size-3" />
            <span>{offers[0].title}</span>
          </p>
        ) : service.description ? (
          <p className="mt-2.5 line-clamp-1 text-[11.5px] font-medium text-zinc-500">
            {t(service.description, service.description)}
          </p>
        ) : null}
      </div>

      {/* Price & Crisp Actions Row */}
      <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-zinc-100 pt-3">
        <div className="flex items-baseline gap-0.5 text-zinc-950 tabular-nums">
          <IndianRupee className="size-3.5 self-center text-zinc-800" strokeWidth={2.5} />
          <span className="text-[17px] font-black tracking-tight">{service.price}</span>
          <span className="text-[11px] font-semibold text-zinc-500 ml-0.5">/{service.unit}</span>
        </div>

        <div className="flex items-center gap-1.5">
          {onEdit && (
            <button
              type="button"
              onClick={onEdit}
              className="inline-flex items-center gap-1 rounded-xl bg-[#F4F7FF] hover:bg-[#EBF1FF] px-3 py-1.5 text-[11.5px] font-bold text-[#0055FF] transition-colors cursor-pointer"
            >
              <Pencil className="size-3" />
              <span>{t("Edit", "Edit")}</span>
            </button>
          )}
          {onAddOffer && (
            <button
              type="button"
              onClick={onAddOffer}
              className="inline-flex items-center gap-1 rounded-xl border border-zinc-200 bg-[#F6F7F9] hover:bg-zinc-200/60 px-2.5 py-1.5 text-[11.5px] font-bold text-zinc-700 transition-colors cursor-pointer"
            >
              <span>{t("Offer", "Offer")}</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleView}
            className="inline-flex items-center gap-0.5 rounded-xl px-2 py-1.5 text-[11.5px] font-bold text-zinc-500 hover:text-zinc-950 transition-colors cursor-pointer"
          >
            <span>{t("Details", "Details")}</span>
            <ChevronRight className="size-3.5" />
          </button>
        </div>
      </div>
    </article>
  );
}

export function StatusPill({
  enabled,
  pendingApproval,
  approvalStatus,
  rejectionReason,
}: {
  enabled: boolean;
  pendingApproval?: boolean;
  approvalStatus?: string;
  rejectionReason?: string;
}) {
  const { t } = useLanguage();
  if (pendingApproval || approvalStatus === "pending") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-0.5 text-[10.5px] font-bold text-amber-800 border border-amber-200">
        <span className="size-1.5 rounded-full bg-amber-500" />
        {t("Pending Approval", "Pending Approval")}
      </span>
    );
  }
  if (approvalStatus === "rejected") {
    return (
      <span
        title={rejectionReason ? t(rejectionReason, rejectionReason) : undefined}
        className="inline-flex items-center gap-1.5 rounded-full bg-rose-50 px-2.5 py-0.5 text-[10.5px] font-bold text-rose-800 border border-rose-200"
      >
        <span className="size-1.5 rounded-full bg-rose-500" />
        {t("Rejected", "Rejected")}
      </span>
    );
  }
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10.5px] font-bold border ${
        enabled
          ? "border-[#DBE4FF] bg-[#F4F7FF] text-[#0055FF]"
          : "border-zinc-200 bg-zinc-100 text-zinc-600"
      }`}
    >
      <span className={`size-1.5 rounded-full ${enabled ? "bg-[#0055FF]" : "bg-zinc-400"}`} />
      {enabled ? t("Live Online", "Live Online") : t("Paused", "Paused")}
    </span>
  );
}

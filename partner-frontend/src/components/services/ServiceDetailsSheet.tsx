import { Clock3, IndianRupee, ImageIcon, Info, Layers, Tag, Trash2, TrendingUp, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useLanguage } from "../../lib/i18n";

import { ReviewRow } from "../PartnerFormPrimitives";
import {
  categoryLabel,
  formatTurnaround,
  formatUpdated,
  offerTypeLabel,
  unitLabel,
  type ManagedService,
  type ServiceOffer,
} from "../../data/partner-services-mock";
import { serviceIcon } from "./service-icons";
import { StatusPill } from "./ServiceCard";

export function ServiceSheet({
  title,
  icon,
  onClose,
  children,
}: {
  title: string;
  icon: ReactNode;
  onClose: () => void;
  children: ReactNode;
}) {
  const { t } = useLanguage();
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center">
      <button
        type="button"
        aria-label={t("Close", "Close")}
        onClick={onClose}
        className="animate-overlay-in absolute inset-0 bg-foreground/40 backdrop-blur-sm"
      />
      <div className="animate-sheet-up relative w-full max-w-md rounded-t-3xl border border-border bg-card p-5 shadow-soft sm:rounded-3xl">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-2xl bg-primary/15 text-brand-dark">
              {icon}
            </span>
            <h3 className="truncate text-sm font-black tracking-tight text-foreground">{t(title, title)}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("Close", "Close")}
            className="shrink-0 rounded-full p-1.5 text-muted-foreground transition-colors hover:text-foreground"
          >
            <X className="size-4" />
          </button>
        </div>
        <div className="mt-4">{children}</div>
      </div>
    </div>
  );
}

/** Read-only "View Details" sheet for a single service. */
export function ServiceDetailsSheet({
  service,
  offers = [],
  open = true,
  onClose,
  onEdit,
  onRemoveOffer,
}: {
  service?: ManagedService | null;
  offers?: ServiceOffer[];
  open?: boolean;
  onClose: () => void;
  onEdit?: () => void;
  onRemoveOffer?: (offerId: string) => Promise<void> | void;
}) {
  const { t } = useLanguage();
  const [removingOfferId, setRemovingOfferId] = useState<string | null>(null);
  if (!service || !open) return null;
  const Icon = serviceIcon(service.icon);
  const isImageUrl = Boolean(
    service.imageLabel &&
      (service.imageLabel.startsWith("http") || service.imageLabel.startsWith("data:")),
  );

  return (
    <ServiceSheet title={t(service.name, service.name)} icon={<Icon className="size-4" />} onClose={onClose}>
      <div className="flex items-center gap-2">
        <StatusPill enabled={service.enabled} />
        <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-[0.65rem] font-bold text-muted-foreground">
          <Layers className="size-3" />
          {t(categoryLabel(service.category), categoryLabel(service.category))}
        </span>
      </div>

      <p className="mt-3 text-xs font-medium leading-relaxed text-muted-foreground">
        {t(service.description, service.description)}
      </p>

      <div className="mt-4 grid grid-cols-2 gap-2">
        <Metric
          icon={IndianRupee}
          label={t("Current Price", "Current Price")}
          value={`₹${service.price} · ${t(unitLabel(service.unit), unitLabel(service.unit))}`}
        />
        <Metric
          icon={Clock3}
          label={t("Processing Time", "Processing Time")}
          value={t(formatTurnaround(service.estimatedHours), formatTurnaround(service.estimatedHours))}
        />
        <Metric
          icon={TrendingUp}
          label={t("Orders This Month", "Orders This Month")}
          value={`${service.ordersThisMonth}`}
        />
        <Metric icon={Tag} label={t("Minimum Order", "Minimum Order")} value={`₹${service.minOrderValue}`} />
      </div>

      <div className="mt-4 space-y-2 rounded-2xl border border-border p-4">
        <ReviewRow label={t("Pricing model", "Pricing model")} value={t(unitLabel(service.unit), unitLabel(service.unit))} />
        <ReviewRow
          label={t("Last updated", "Last updated")}
          value={t(formatUpdated(service.updatedMinutesAgo), formatUpdated(service.updatedMinutesAgo))}
        />
        <ReviewRow
          label={t("Service image", "Service image")}
          value={
            isImageUrl
              ? t("Uploaded", "Uploaded")
              : service.imageLabel
                ? t(service.imageLabel, service.imageLabel)
                : t("No image uploaded", "No image uploaded")
          }
        />
        {isImageUrl && service.imageLabel ? (
          <img
            src={service.imageLabel}
            alt={service.name}
            className="mt-2 h-24 w-full rounded-xl object-cover border border-border"
          />
        ) : null}
      </div>

      <div className="mt-4">
        <p className="text-[0.68rem] font-bold uppercase tracking-widest text-muted-foreground">
          {t("Offers", "Offers")}
        </p>
        {offers.length === 0 ? (
          <p className="mt-2 flex items-center gap-1.5 text-[0.7rem] font-medium text-muted-foreground">
            <Info className="size-3.5" />
            {t("No active offers on this service.", "No active offers on this service.")}
          </p>
        ) : (
          <ul className="mt-2 space-y-2">
            {offers.map((offer) => (
              <li
                key={offer.id}
                className="flex items-center justify-between gap-3 rounded-2xl bg-muted px-3 py-2.5"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[0.72rem] font-bold tracking-tight text-foreground">
                    {t(offer.title, offer.title)}
                  </span>
                  <span className="block text-[0.65rem] font-medium text-muted-foreground">
                    {t(offerTypeLabel(offer.type), offerTypeLabel(offer.type))} · {t("till", "till")}{" "}
                    {t(offer.validTill, offer.validTill)}
                  </span>
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-[0.72rem] font-black text-brand-green-dark">
                    {offer.type === "flat" ? `₹${offer.value}` : `${offer.value}%`}
                  </span>
                  {onRemoveOffer ? (
                    <button
                      type="button"
                      disabled={removingOfferId === offer.id}
                      onClick={async () => {
                        setRemovingOfferId(offer.id);
                        try {
                          await onRemoveOffer(offer.id);
                        } finally {
                          setRemovingOfferId(null);
                        }
                      }}
                      aria-label={t("Remove offer", "Remove offer")}
                      className="rounded-lg p-1.5 text-zinc-400 hover:bg-rose-50 hover:text-rose-600 transition-colors disabled:opacity-50 cursor-pointer"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="mt-5 grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={onClose}
          className="ripple rounded-2xl border border-border bg-card px-4 py-3 text-xs font-bold tracking-tight text-foreground transition-all duration-300 active:scale-[0.97]"
        >
          {t("Close", "Close")}
        </button>
        <button
          type="button"
          onClick={onEdit}
          className="ripple rounded-2xl bg-primary px-4 py-3 text-xs font-black tracking-tight text-primary-foreground transition-all duration-300 active:scale-[0.97]"
        >
          {t("Edit Service", "Edit Service")}
        </button>
      </div>
    </ServiceSheet>
  );
}

function Metric({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof Clock3;
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-2xl bg-muted px-3 py-2.5">
      <span className="flex items-center gap-1 text-[0.62rem] font-bold uppercase tracking-wider text-muted-foreground">
        <Icon className="size-3" />
        {label}
      </span>
      <p className="mt-1 truncate text-[0.78rem] font-black tracking-tight text-foreground">
        {value}
      </p>
    </div>
  );
}

export { ImageIcon as ServiceImageIcon };

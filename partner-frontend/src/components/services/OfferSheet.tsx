import { Loader2, Tag } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { useLanguage } from "../../lib/i18n";

import { ChoiceChip, FormField } from "../PartnerFormPrimitives";
import {
  OFFER_TYPES,
  type ManagedService,
  type OfferType,
  type ServiceOffer,
} from "../../data/partner-services-mock";
import { ServiceSheet } from "./ServiceDetailsSheet";

/** Create-offer sheet — wired to live `/api/partner/offers`. */
export function OfferSheet({
  services,
  presetServiceId,
  onClose,
  onCreate,
}: {
  services: ManagedService[];
  presetServiceId?: string;
  onClose: () => void;
  onCreate: (offer: Omit<ServiceOffer, "id">) => Promise<void> | void;
}) {
  const { t } = useLanguage();
  const [serviceId, setServiceId] = useState(presetServiceId ?? services[0]?.id ?? "");
  const [type, setType] = useState<OfferType>("flat");
  const [value, setValue] = useState("");
  const [title, setTitle] = useState("");
  const [validTill, setValidTill] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const isFlat = type === "flat";
  const selectedOfferHint = OFFER_TYPES.find((option) => option.id === type)?.hint;

  const submit = async () => {
    const amount = Number(value);
    if (!serviceId) return setError(t("Pick a service for this offer", "Pick a service for this offer"));
    if (!Number.isFinite(amount) || amount <= 0)
      return setError(t("Enter a discount value", "Enter a discount value"));
    if (!isFlat && amount > 90)
      return setError(t("Percentage discount must be 90% or less", "Percentage discount must be 90% or less"));
    if (title.trim().length < 3)
      return setError(t("Give the offer a short name", "Give the offer a short name"));
    setError(null);
    setSubmitting(true);
    try {
      await onCreate({
        serviceId,
        type,
        value: amount,
        title: title.trim(),
        validTill: validTill.trim() || t("No end date", "No end date"),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : t("Failed to create offer", "Failed to create offer");
      setError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ServiceSheet
      title={t("Create Offer", "Create Offer")}
      icon={<Tag className="size-4" />}
      onClose={onClose}
    >
      <div className="space-y-4">
        <div>
          <p className="text-[0.68rem] font-bold uppercase tracking-widest text-muted-foreground">
            {t("Offer Type", "Offer Type")}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {OFFER_TYPES.map((option) => (
              <ChoiceChip
                key={option.id}
                label={t(option.label, option.label)}
                selected={type === option.id}
                onClick={() => setType(option.id)}
              />
            ))}
          </div>
          <p className="mt-1.5 text-[0.68rem] font-medium text-muted-foreground">
            {selectedOfferHint ? t(selectedOfferHint, selectedOfferHint) : null}
          </p>
        </div>

        <label className="block">
          <span className="text-[0.68rem] font-bold uppercase tracking-widest text-muted-foreground">
            {t("Applies To", "Applies To")}
          </span>
          <div className="field-focus mt-2 flex items-center rounded-2xl border border-border bg-card px-4 py-3 shadow-soft">
            <select
              value={serviceId}
              onChange={(event) => setServiceId(event.target.value)}
              className="min-w-0 flex-1 appearance-none bg-transparent text-sm font-semibold tracking-tight text-foreground outline-none"
            >
              {services.map((service) => (
                <option key={service.id} value={service.id}>
                  {t(service.name, service.name)}
                </option>
              ))}
            </select>
          </div>
        </label>

        <FormField
          id="offer-value"
          label={isFlat ? t("Discount Amount", "Discount Amount") : t("Discount Percentage", "Discount Percentage")}
          prefix={isFlat ? "₹" : "%"}
          type="number"
          min="1"
          max={isFlat ? undefined : 90}
          step="1"
          inputMode="numeric"
          placeholder={isFlat ? "50" : "15"}
          value={value}
          onChange={(event) => setValue(event.target.value.replace(/[^\d]/g, ""))}
        />

        <FormField
          id="offer-title"
          label={t("Offer Name", "Offer Name")}
          icon={Tag}
          placeholder={t("e.g. Festival Sparkle Sale", "e.g. Festival Sparkle Sale")}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />

        <FormField
          id="offer-valid"
          label={t("Valid Till", "Valid Till")}
          placeholder={t("e.g. 30 Sep", "e.g. 30 Sep")}
          hint={t(
            "Limited-time and festival offers show this window to customers.",
            "Limited-time and festival offers show this window to customers."
          )}
          value={validTill}
          onChange={(event) => setValidTill(event.target.value)}
        />

        <p className="text-[0.68rem] font-medium text-muted-foreground">
          {t(
            "Saved directly to your store rate card & customer storefront offers.",
            "Saved directly to your store rate card & customer storefront offers."
          )}
        </p>

        {error ? (
          <p className="animate-soft-fade text-[0.7rem] font-semibold text-destructive">{error}</p>
        ) : null}

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="ripple rounded-2xl border border-border bg-card px-4 py-3 text-xs font-bold tracking-tight text-foreground transition-all duration-300 active:scale-[0.97] disabled:opacity-50 cursor-pointer"
          >
            {t("Cancel", "Cancel")}
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => void submit()}
            className="ripple inline-flex items-center justify-center gap-1.5 rounded-2xl bg-primary px-4 py-3 text-xs font-black tracking-tight text-primary-foreground transition-all duration-300 active:scale-[0.97] disabled:opacity-60 cursor-pointer"
          >
            {submitting ? <Loader2 className="size-3.5 animate-spin" /> : null}
            <span>{submitting ? t("Saving...", "Saving...") : t("Create Offer", "Create Offer")}</span>
          </button>
        </div>
      </div>
    </ServiceSheet>
  );
}

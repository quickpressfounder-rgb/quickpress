import { Clock3, ImageIcon, Layers, Tag } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { uploadPartnerServiceImage } from "@/api/partner/partner-profile-api";
import { useLanguage } from "../../lib/i18n";

import {
  ChoiceChip,
  FormField,
  SectionCard,
  TextAreaField,
  UploadTile,
} from "../PartnerFormPrimitives";
import { ToggleRow } from "../PartnerPrimitives";
import {
  SERVICE_CATEGORIES,
  SERVICE_UNITS,
  type ServiceCategoryId,
  type ServiceUnit,
} from "../../data/partner-services-mock";

export type ServiceFormValues = {
  name: string;
  category: ServiceCategoryId;
  description: string;
  price: string;
  unit: ServiceUnit;
  estimatedHours: string;
  minOrderValue: string;
  imageLabel: string;
  enabled: boolean;
};

export type ServiceFormErrors = Partial<Record<keyof ServiceFormValues, string>>;

export function emptyServiceForm(): ServiceFormValues {
  return {
    name: "",
    category: "wash",
    description: "",
    price: "",
    unit: "kg",
    estimatedHours: "24",
    minOrderValue: "199",
    imageLabel: "",
    enabled: true,
  };
}

export function validateServiceForm(values: ServiceFormValues, mode: "create" | "edit") {
  const errors: ServiceFormErrors = {};
  if (mode === "create" && values.name.trim().length < 3) {
    errors.name = "Enter a service name (min 3 characters)";
  }
  if (values.description.trim().length < 10) {
    errors.description = "Add a short description customers will understand";
  }
  const price = Number(values.price);
  if (!Number.isFinite(price) || price <= 0) {
    errors.price = "Enter a base price above ₹0";
  }
  const hours = Number(values.estimatedHours);
  if (!Number.isFinite(hours) || hours <= 0) {
    errors.estimatedHours = "Estimated time must be at least 1 hour";
  }
  const minOrder = Number(values.minOrderValue);
  if (!Number.isFinite(minOrder) || minOrder < 0) {
    errors.minOrderValue = "Enter a valid minimum order value";
  }
  return errors;
}

/**
 * Shared Add / Edit service form. `mode="edit"` locks identity fields
 * (name, category, unit) and only exposes pricing, description, time,
 * availability and the image placeholder.
 */
export function ServiceForm({
  mode,
  values,
  errors,
  onChange,
}: {
  mode: "create" | "edit";
  values: ServiceFormValues;
  errors: ServiceFormErrors;
  onChange: <K extends keyof ServiceFormValues>(key: K, value: ServiceFormValues[K]) => void;
}) {
  const { t } = useLanguage();
  const [uploadingImage, setUploadingImage] = useState(false);
  const isCreate = mode === "create";
  const lockedUnitLabel = SERVICE_UNITS.find((unit) => unit.id === values.unit)?.label;

  const handleImagePick = async (dataUrl: string) => {
    if (!dataUrl) {
      onChange("imageLabel", "");
      return;
    }
    onChange("imageLabel", dataUrl);
    setUploadingImage(true);
    try {
      const res = await uploadPartnerServiceImage(dataUrl);
      if (res?.url) {
        onChange("imageLabel", res.url);
        toast.success(t("Service photo uploaded!", "Service photo uploaded!"));
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("Failed to upload image", "Failed to upload image"));
    } finally {
      setUploadingImage(false);
    }
  };

  return (
    <div className="space-y-4">
      {isCreate ? (
        <SectionCard title={t("Service basics", "Service basics")}>
          <FormField
            id="service-name"
            label={t("Service Name", "Service Name")}
            icon={Tag}
            placeholder={t("e.g. Wash & Fold", "e.g. Wash & Fold")}
            value={values.name}
            error={errors.name ? t(errors.name, errors.name) : undefined}
            onChange={(event) => onChange("name", event.target.value)}
          />

          <div>
            <p className="text-[0.68rem] font-bold uppercase tracking-widest text-muted-foreground">
              {t("Category", "Category")}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {SERVICE_CATEGORIES.map((category) => (
                <ChoiceChip
                  key={category.id}
                  label={t(category.label, category.label)}
                  icon={Layers}
                  selected={values.category === category.id}
                  onClick={() => onChange("category", category.id)}
                />
              ))}
            </div>
          </div>
        </SectionCard>
      ) : null}

      <SectionCard title={t("Description", "Description")}>
        <TextAreaField
          id="service-description"
          label={t("Short Description", "Short Description")}
          value={values.description}
          error={errors.description ? t(errors.description, errors.description) : undefined}
          placeholder={t(
            "What's included, fabric care notes, packaging…",
            "What's included, fabric care notes, packaging…"
          )}
          onChange={(next: string) => onChange("description", next)}
        />
      </SectionCard>

      <SectionCard title={t("Pricing", "Pricing")}>
        <FormField
          id="service-price"
          label={t("Base Price", "Base Price")}
          prefix="₹"
          type="number"
          min="1"
          step="1"
          inputMode="numeric"
          placeholder="79"
          value={values.price}
          error={errors.price ? t(errors.price, errors.price) : undefined}
          onChange={(event) => onChange("price", event.target.value.replace(/[^\d]/g, ""))}
        />

        {isCreate ? (
          <div>
            <p className="text-[0.68rem] font-bold uppercase tracking-widest text-muted-foreground">
              {t("Pricing Unit", "Pricing Unit")}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {SERVICE_UNITS.map((unit) => (
                <ChoiceChip
                  key={unit.id}
                  label={t(unit.label, unit.label)}
                  selected={values.unit === unit.id}
                  onClick={() => onChange("unit", unit.id)}
                />
              ))}
            </div>
          </div>
        ) : (
          <p className="rounded-2xl bg-muted px-4 py-3 text-[0.7rem] font-semibold text-muted-foreground">
            {t("Pricing unit locked to", "Pricing unit locked to")}{" "}
            <span className="text-foreground">
              {lockedUnitLabel ? t(lockedUnitLabel, lockedUnitLabel) : ""}
            </span>{" "}
            {t("for live services.", "for live services.")}
          </p>
        )}

        <FormField
          id="service-min-order"
          label={t("Minimum Order Value", "Minimum Order Value")}
          prefix="₹"
          inputMode="numeric"
          placeholder="199"
          value={values.minOrderValue}
          error={errors.minOrderValue ? t(errors.minOrderValue, errors.minOrderValue) : undefined}
          onChange={(event) => onChange("minOrderValue", event.target.value.replace(/[^\d]/g, ""))}
        />
      </SectionCard>

      <SectionCard title={t("Turnaround", "Turnaround")}>
        <FormField
          id="service-time"
          label={t("Estimated Time (hours)", "Estimated Time (hours)")}
          icon={Clock3}
          inputMode="numeric"
          placeholder="24"
          hint={t("Shown to customers as the delivery promise.", "Shown to customers as the delivery promise.")}
          value={values.estimatedHours}
          error={errors.estimatedHours ? t(errors.estimatedHours, errors.estimatedHours) : undefined}
          onChange={(event) => onChange("estimatedHours", event.target.value.replace(/[^\d]/g, ""))}
        />
      </SectionCard>

      <SectionCard title={t("Service image", "Service image")}>
        <UploadTile
          label={uploadingImage ? t("Uploading photo...", "Uploading photo...") : t("Service Image", "Service Image")}
          hint={t("Tap to upload garment/service photo", "Tap to upload garment/service photo")}
          icon={ImageIcon}
          aspect="wide"
          value={values.imageLabel}
          onPick={(dataUrl) => void handleImagePick(dataUrl)}
          onClear={() => onChange("imageLabel", "")}
        />
      </SectionCard>

      <SectionCard title={t("Availability", "Availability")}>
        <ToggleRow
          icon={Layers}
          label={t("Available for orders", "Available for orders")}
          description={
            values.enabled
              ? t("Live on the customer app", "Live on the customer app")
              : t("Hidden from customers", "Hidden from customers")
          }
          checked={values.enabled}
          onChange={(next) => onChange("enabled", next)}
        />
      </SectionCard>
    </div>
  );
}

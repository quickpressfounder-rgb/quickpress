import { useNavigate } from "@tanstack/react-router";
import { ArrowLeft, Info, Save, Tag } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Toaster } from "@/shared/ui/sonner";
import { OfferSheet } from "../components/services/OfferSheet";
import { ServiceEmptyState } from "../components/services/ServiceEmptyState";
import {
  ServiceForm,
  validateServiceForm,
  type ServiceFormErrors,
  type ServiceFormValues,
} from "../components/services/ServiceForm";
import { ServiceFormSkeleton } from "../components/services/ServiceSkeletons";
import { ServiceSuccessOverlay } from "../components/services/ServiceSuccessOverlay";
import { usePartnerServices } from "../context/PartnerServicesContext";
import { useLanguage } from "../lib/i18n";
import { partnerRoutes } from "../navigation/partner-routes";

export function EditServiceScreen({ serviceId }: { serviceId: string }) {
  const navigate = useNavigate();
  const { t } = useLanguage();
  const { services, isLoading, getService, updateService, addOffer } = usePartnerServices();
  const service = getService(serviceId);

  const [values, setValues] = useState<ServiceFormValues | null>(null);
  const [errors, setErrors] = useState<ServiceFormErrors>({});
  const [success, setSuccess] = useState<string | null>(null);
  const [offerSheetOpen, setOfferSheetOpen] = useState(false);

  const form: ServiceFormValues | null =
    values ??
    (service
      ? {
          name: service.name,
          category: service.category,
          description: service.description,
          price: String(service.price),
          unit: service.unit,
          estimatedHours: String(service.estimatedHours),
          minOrderValue: String(service.minOrderValue),
          imageLabel: service.imageLabel ?? "",
          enabled: service.enabled,
        }
      : null);

  const change = <K extends keyof ServiceFormValues>(key: K, value: ServiceFormValues[K]) => {
    if (!form) return;
    setValues({ ...form, [key]: value });
    setErrors((prev) => ({ ...prev, [key]: undefined }));
  };

  const [isSaving, setIsSaving] = useState(false);

  const submit = async () => {
    if (!form || !service) return;
    const nextErrors = validateServiceForm(form, "edit");
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setIsSaving(true);
    try {
      await updateService(service.id, {
        name: form.name.trim(),
        category: form.category,
        unit: form.unit,
        description: form.description.trim(),
        price: Number(form.price),
        estimatedHours: Number(form.estimatedHours),
        minOrderValue: Number(form.minOrderValue),
        enabled: form.enabled,
        imageLabel: form.imageLabel || null,
      });
      setSuccess(
        t(
          "Service update submitted for Admin approval! Admin verification ke baad live hogi.",
          "Service update submitted for Admin approval!",
        ),
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("Failed to update service", "Failed to update service"));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <main className="min-h-screen bg-[#F6F7F9] text-zinc-950">
      {/* Sticky Clean Header */}
      <header className="sticky top-0 z-30 border-b border-zinc-200/80 bg-white/95 backdrop-blur-md app-header-safe">
        <div className="mx-auto flex h-14 max-w-2xl items-center gap-3 px-4 sm:px-6">
          <button
            type="button"
            onClick={() => navigate({ to: partnerRoutes.services })}
            aria-label="Back"
            className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-zinc-200 bg-[#F6F7F9] text-zinc-900 hover:bg-zinc-100 active:scale-95 transition-all cursor-pointer"
          >
            <ArrowLeft className="size-4" />
          </button>
          <div className="min-w-0">
            <h1 className="truncate text-[15px] font-extrabold tracking-tight text-zinc-950">
              {service
                ? `${t("Edit", "Edit")} ${t(service.name, service.name)}`
                : t("Edit Service", "Edit Service")}
            </h1>
            <p className="truncate text-[11px] font-semibold text-zinc-500">
              {t("Update rate, turnaround & availability", "Update rate, turnaround & availability")}
            </p>
          </div>
        </div>
      </header>

      <div className="mx-auto w-full max-w-2xl px-4 pb-28 pt-4 sm:px-6">
        {isLoading && !service ? (
          <ServiceFormSkeleton />
        ) : !service || !form ? (
          <div className="pt-4">
            <ServiceEmptyState
              variant="no-results"
              onAction={() => navigate({ to: partnerRoutes.services })}
            />
          </div>
        ) : (
          <div className="space-y-3.5">
            {(service.pendingApproval || service.approvalStatus === "pending") && (
              <div className="flex items-start gap-2 rounded-[16px] border border-amber-200 bg-amber-50/80 p-3.5 text-xs font-medium text-amber-950">
                <Info className="size-4 shrink-0 mt-0.5 text-amber-700" />
                <span>
                  {t(
                    "This service has changes currently under Admin review. Saving will update your pending request.",
                    "This service has changes currently under Admin review. Saving will update your pending request.",
                  )}
                </span>
              </div>
            )}

            {service.approvalStatus === "rejected" && (
              <div className="flex items-start gap-2 rounded-[16px] border border-rose-200 bg-rose-50/80 p-3.5 text-xs font-medium text-rose-900">
                <Info className="size-4 shrink-0 mt-0.5 text-rose-600" />
                <span>
                  <strong>{t("Admin Rejected:", "Admin Rejected:")}</strong>{" "}
                  {service.rejectionReason ||
                    t("Please update details and resubmit.", "Please update details and resubmit.")}
                </span>
              </div>
            )}

            <div className="rounded-[20px] border border-zinc-200/90 bg-white p-4 sm:p-5">
              <ServiceForm mode="edit" values={form} errors={errors} onChange={change} />
            </div>

            <button
              type="button"
              onClick={() => setOfferSheetOpen(true)}
              className="flex w-full items-center justify-center gap-2 rounded-[16px] border border-[#DBE4FF] bg-[#F4F7FF] hover:bg-[#EBF1FF] px-4 py-3 text-xs font-bold text-[#0055FF] transition-colors cursor-pointer"
            >
              <Tag className="size-3.5" />
              {t("Add promotional offer for this service", "Add promotional offer for this service")}
            </button>
          </div>
        )}
      </div>

      {service && form && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-zinc-200/80 bg-white/95 backdrop-blur-md px-4 py-3">
          <div className="mx-auto max-w-2xl">
            <button
              type="button"
              onClick={() => void submit()}
              disabled={isSaving}
              className="flex w-full items-center justify-center gap-2 rounded-[13px] bg-[#0055FF] hover:bg-[#0044CC] py-3 text-xs font-extrabold text-white transition-colors active:scale-[0.98] disabled:opacity-60 cursor-pointer"
            >
              <Save className="size-4" />
              {isSaving
                ? t("Submitting...", "Submitting...")
                : t("Submit Changes for Admin Approval", "Submit Changes for Admin Approval")}
            </button>
          </div>
        </div>
      )}

      {offerSheetOpen && service ? (
        <OfferSheet
          services={services}
          presetServiceId={service.id}
          onClose={() => setOfferSheetOpen(false)}
          onCreate={(offer) => {
            addOffer(offer);
            setOfferSheetOpen(false);
            setSuccess("Offer created for this session");
          }}
        />
      ) : null}

      <ServiceSuccessOverlay
        message={success}
        onDone={() => {
          setSuccess(null);
          void navigate({ to: partnerRoutes.services });
        }}
      />
      <Toaster />
    </main>
  );
}

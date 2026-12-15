import { useNavigate } from "@tanstack/react-router";
import { ArrowLeft, Check, Clock, Layers, Plus, Search, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { fetchCategoryWiseMasterCatalog } from "@/api/partner/partner-services-api";
import { Toaster } from "@/shared/ui/sonner";
import {
  ServiceForm,
  emptyServiceForm,
  validateServiceForm,
  type ServiceFormErrors,
  type ServiceFormValues,
} from "../components/services/ServiceForm";
import { ServiceSuccessOverlay } from "../components/services/ServiceSuccessOverlay";
import { usePartnerServices } from "../context/PartnerServicesContext";
import {
  findMatchingPartnerService,
  toCatalogTemplate,
  type CatalogTemplate,
} from "../lib/catalog-helpers";
import { useLanguage } from "../lib/i18n";
import { partnerRoutes } from "../navigation/partner-routes";

export function AddServiceScreen() {
  const navigate = useNavigate();
  const { t } = useLanguage();
  const { services, addService } = usePartnerServices();

  const [modeTab, setModeTab] = useState<"catalog" | "custom">("catalog");

  // Custom Service Form state
  const [values, setValues] = useState<ServiceFormValues>(emptyServiceForm);
  const [linkedCatalogMeta, setLinkedCatalogMeta] = useState<{
    categoryId?: string;
    masterServiceId?: string;
  } | null>(null);
  const [errors, setErrors] = useState<ServiceFormErrors>({});
  const [success, setSuccess] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Admin Master Catalog state
  const [catalogItems, setCatalogItems] = useState<CatalogTemplate[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [catalogSearch, setCatalogSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [rateInputs, setRateInputs] = useState<Record<string, string>>({});
  const [submittingCatalogId, setSubmittingCatalogId] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setLoadingCatalog(true);
    fetchCategoryWiseMasterCatalog()
      .then(({ services: rawItems }) => {
        if (!alive) return;
        const map = new Map<string, CatalogTemplate>();
        for (const raw of rawItems) {
          const tpl = toCatalogTemplate(raw);
          const key = `${tpl.categoryName.toLowerCase()}::${tpl.name.trim().toLowerCase()}`;
          map.set(key, tpl);
        }
        setCatalogItems(Array.from(map.values()));
      })
      .catch(() => {
        if (alive) toast.error(t("Failed to load Admin catalog", "Failed to load Admin catalog"));
      })
      .finally(() => {
        if (alive) setLoadingCatalog(false);
      });
    return () => {
      alive = false;
    };
  }, [t]);

  const categoryTabs = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of catalogItems) {
      counts.set(item.categoryName, (counts.get(item.categoryName) || 0) + 1);
    }
    return [
      { id: "all", label: t("All", "All"), count: catalogItems.length },
      ...Array.from(counts.entries()).map(([name, count]) => ({
        id: name,
        label: t(name, name),
        count,
      })),
    ];
  }, [catalogItems, t]);

  const filteredCatalog = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    return catalogItems.filter((item) => {
      if (selectedCategory !== "all" && item.categoryName !== selectedCategory) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.categoryName.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q)
      );
    });
  }, [catalogItems, selectedCategory, catalogSearch]);

  const change = <K extends keyof ServiceFormValues>(key: K, value: ServiceFormValues[K]) => {
    setValues((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => ({ ...prev, [key]: undefined }));
  };

  const handleCustomizeCatalogItem = (tpl: CatalogTemplate) => {
    const typedPrice = rateInputs[tpl.id];
    const resolvedPrice =
      typedPrice !== undefined && Number(typedPrice) > 0
        ? String(Math.round(Number(typedPrice)))
        : tpl.price > 0
          ? String(Math.round(tpl.price))
          : "";
    setValues({
      name: tpl.name,
      category: tpl.category,
      description: tpl.description,
      price: resolvedPrice,
      unit: tpl.unit,
      estimatedHours: String(tpl.estimatedHours || 24),
      minOrderValue: resolvedPrice || "199",
      imageLabel: "",
      enabled: true,
    });
    setLinkedCatalogMeta({
      ...(tpl.categoryId ? { categoryId: tpl.categoryId } : {}),
      masterServiceId: tpl.masterServiceId,
    });
    setErrors({});
    setModeTab("custom");
  };

  const handleSubmitCatalogItem = async (tpl: CatalogTemplate) => {
    const rawEntered = rateInputs[tpl.id];
    const chosenPrice = Math.round(Number(rawEntered !== undefined ? rawEntered : tpl.price));
    if (!Number.isFinite(chosenPrice) || chosenPrice <= 0) {
      toast.error(t("Please enter your store ₹ rate first.", "Please enter your store ₹ rate first."));
      return;
    }
    setSubmittingCatalogId(tpl.id);
    try {
      await addService({
        name: tpl.name,
        category: tpl.category,
        ...(tpl.categoryId ? { categoryId: tpl.categoryId } : {}),
        masterServiceId: tpl.masterServiceId,
        icon: "premium",
        description: tpl.description,
        price: chosenPrice,
        unit: tpl.unit,
        estimatedHours: tpl.estimatedHours,
        minOrderValue: chosenPrice,
        enabled: false,
        imageLabel: null,
      } as any);
      toast.success(
        t(
          'Submitted "{name}" at ₹{price} — activates after Admin approval.',
          { name: tpl.name, price: chosenPrice },
          `Submitted "${tpl.name}" at ₹${chosenPrice} — activates after Admin approval.`,
        ),
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("Failed to add service", "Failed to add service"));
    } finally {
      setSubmittingCatalogId(null);
    }
  };

  const submitCustom = async () => {
    const nextErrors = validateServiceForm(values, "create");
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setIsSaving(true);
    try {
      await addService({
        name: values.name.trim(),
        category: values.category,
        ...(linkedCatalogMeta?.categoryId ? { categoryId: linkedCatalogMeta.categoryId } : {}),
        ...(linkedCatalogMeta?.masterServiceId ? { masterServiceId: linkedCatalogMeta.masterServiceId } : {}),
        icon: "premium",
        description: values.description.trim(),
        price: Number(values.price),
        unit: values.unit,
        estimatedHours: Number(values.estimatedHours),
        minOrderValue: Number(values.minOrderValue),
        enabled: false,
        imageLabel: values.imageLabel || null,
      } as any);
      setSuccess(
        t(
          "Service submitted for Admin approval! Admin verification ke baad live hogi.",
          "Service submitted for Admin approval!",
        ),
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("Failed to add service", "Failed to add service"));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <main className="min-h-screen bg-[#F6F7F9] text-zinc-950">
      {/* Clean Sticky Header */}
      <header className="sticky top-0 z-30 border-b border-zinc-200/80 bg-white/95 backdrop-blur-md app-header-safe">
        <div className="mx-auto flex h-14 max-w-3xl items-center gap-3 px-4 sm:px-6">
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
              {t("Add Service", "Add Service")}
            </h1>
            <p className="truncate text-[11px] font-semibold text-zinc-500">
              {t("Pick from Admin catalog or set custom rate", "Pick from Admin catalog or set custom rate")}
            </p>
          </div>
        </div>
      </header>

      <div className="mx-auto w-full max-w-3xl px-4 pb-28 pt-4 sm:px-6 space-y-3.5">
        {/* Mode Switcher */}
        <div className="grid grid-cols-2 gap-1 rounded-[14px] border border-zinc-200 bg-white p-1">
          <button
            type="button"
            onClick={() => setModeTab("catalog")}
            className={`flex items-center justify-center gap-1.5 rounded-[10px] py-2 text-xs font-bold transition-colors cursor-pointer ${
              modeTab === "catalog" ? "bg-[#0055FF] text-white" : "text-zinc-600 hover:text-zinc-950"
            }`}
          >
            <Layers className="size-3.5" />
            <span>
              {t("Admin Catalog", "Admin Catalog")} ({catalogItems.length})
            </span>
          </button>
          <button
            type="button"
            onClick={() => setModeTab("custom")}
            className={`flex items-center justify-center gap-1.5 rounded-[10px] py-2 text-xs font-bold transition-colors cursor-pointer ${
              modeTab === "custom" ? "bg-[#0055FF] text-white" : "text-zinc-600 hover:text-zinc-950"
            }`}
          >
            <Plus className="size-3.5" />
            <span>{t("Custom Service", "Custom Service")}</span>
          </button>
        </div>

        {/* Review Note */}
        <p className="px-1 text-[11.5px] font-medium text-zinc-500">
          {t(
            "Added services stay in Admin review before going live on your customer storefront.",
            "Added services stay in Admin review before going live on your customer storefront.",
          )}
        </p>

        {modeTab === "catalog" ? (
          <div className="space-y-3">
            {/* Search & Category Pills Card */}
            <div className="rounded-[20px] border border-zinc-200/90 bg-white p-3 space-y-2.5">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 size-3.5 -translate-y-1/2 text-zinc-400" />
                <input
                  type="text"
                  value={catalogSearch}
                  onChange={(e) => setCatalogSearch(e.target.value)}
                  placeholder={t(
                    "Search Admin catalog (Shirt, Blazer, Dry Clean)...",
                    "Search Admin catalog (Shirt, Blazer, Dry Clean)...",
                  )}
                  className="h-9.5 w-full rounded-xl border border-zinc-200 bg-[#F6F7F9] pl-9 pr-8 text-xs font-medium text-zinc-950 placeholder:text-zinc-400 focus:border-[#0055FF] focus:bg-white focus:outline-none"
                />
                {catalogSearch ? (
                  <button
                    type="button"
                    onClick={() => setCatalogSearch("")}
                    aria-label={t("Clear", "Clear")}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 cursor-pointer"
                  >
                    <X className="size-3.5" />
                  </button>
                ) : null}
              </div>

              {categoryTabs.length > 1 ? (
                <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
                  {categoryTabs.map((cat) => {
                    const active = selectedCategory === cat.id;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setSelectedCategory(cat.id)}
                        className={`shrink-0 rounded-full px-3 py-1.5 text-[11.5px] font-bold transition-colors cursor-pointer tabular-nums ${
                          active
                            ? "bg-[#0055FF] text-white shadow-[0_3px_10px_-2px_rgba(0,85,255,0.35)]"
                            : "bg-[#F6F7F9] text-zinc-600 hover:text-zinc-950"
                        }`}
                      >
                        {cat.label} ({cat.count})
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>

            {/* Catalog Items */}
            {loadingCatalog ? (
              <div className="space-y-2.5">
                {[1, 2, 3, 4].map((idx) => (
                  <div
                    key={idx}
                    className="h-24 animate-pulse rounded-[20px] border border-zinc-200/80 bg-white"
                  />
                ))}
              </div>
            ) : filteredCatalog.length === 0 ? (
              <div className="rounded-[20px] border border-zinc-200/90 bg-white p-8 text-center space-y-3">
                <p className="text-xs font-semibold text-zinc-600">
                  {t("No matching services found in Admin catalog.", "No matching services found in Admin catalog.")}
                </p>
                <button
                  type="button"
                  onClick={() => setModeTab("custom")}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0055FF] px-4 py-2 text-xs font-bold text-white cursor-pointer"
                >
                  <Plus className="size-3.5" />
                  {t("Create Custom Service", "Create Custom Service")}
                </button>
              </div>
            ) : (
              <div className="space-y-2.5">
                {filteredCatalog.map((tpl) => {
                  const existingMatch = findMatchingPartnerService(tpl, services);
                  const isPending = Boolean(
                    existingMatch &&
                      (existingMatch.pendingApproval || existingMatch.approvalStatus === "pending"),
                  );
                  const isRejected = existingMatch?.approvalStatus === "rejected";
                  const isSubmitting = submittingCatalogId === tpl.id;
                  const priceDraft =
                    rateInputs[tpl.id] ?? (tpl.price > 0 ? String(Math.round(tpl.price)) : "");

                  return (
                    <div
                      key={tpl.id}
                      className="rounded-[20px] border border-zinc-200/90 bg-white p-4 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <h3 className="text-[14px] font-extrabold text-zinc-950 truncate">
                            {t(tpl.name, tpl.name)}
                          </h3>
                          <p className="mt-0.5 flex items-center gap-1.5 text-[11px] font-semibold text-zinc-500">
                            <span>{t(tpl.categoryName, tpl.categoryName)}</span>
                            <span>·</span>
                            <Clock className="size-3 text-zinc-400" />
                            <span>
                              {tpl.estimatedHours}h · /{t(tpl.unit, tpl.unit)}
                            </span>
                          </p>
                          {tpl.description && (
                            <p className="mt-1 line-clamp-1 text-xs text-zinc-500">
                              {t(tpl.description, tpl.description)}
                            </p>
                          )}
                        </div>

                        {existingMatch ? (
                          <span
                            className={`shrink-0 inline-flex items-center gap-1 text-[11px] font-bold ${
                              isPending
                                ? "text-amber-700"
                                : isRejected
                                  ? "text-rose-600"
                                  : "text-emerald-600"
                            }`}
                          >
                            {!isPending && !isRejected && <Check className="size-3.5" />}
                            {isPending
                              ? t("Pending Review", "Pending Review")
                              : isRejected
                                ? t("Rejected", "Rejected")
                                : t("Added", "Added")}
                          </span>
                        ) : null}
                      </div>

                      {!existingMatch ? (
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-zinc-100">
                          <div className="flex items-center gap-2">
                            <label className="flex items-center gap-1 rounded-xl border border-zinc-200 bg-[#F6F7F9] px-2.5 py-1.5 text-xs font-bold text-zinc-950 focus-within:border-[#0055FF] focus-within:bg-white">
                              <span className="text-zinc-500">₹</span>
                              <input
                                type="number"
                                min={1}
                                placeholder={t("Rate", "Rate")}
                                value={priceDraft}
                                onChange={(e) =>
                                  setRateInputs((prev) => ({ ...prev, [tpl.id]: e.target.value }))
                                }
                                aria-label={`Store rate for ${tpl.name}`}
                                className="w-16 bg-transparent text-xs font-extrabold text-zinc-950 outline-none tabular-nums"
                              />
                              <span className="text-[11px] font-semibold text-zinc-500">
                                /{tpl.unit}
                              </span>
                            </label>

                            <button
                              type="button"
                              onClick={() => handleCustomizeCatalogItem(tpl)}
                              className="rounded-xl border border-zinc-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                            >
                              {t("Customize", "Customize")}
                            </button>
                          </div>

                          <button
                            type="button"
                            disabled={isSubmitting}
                            onClick={() => void handleSubmitCatalogItem(tpl)}
                            className="inline-flex items-center gap-1 rounded-xl bg-[#0055FF] hover:bg-[#0044CC] px-3.5 py-1.5 text-xs font-bold text-white transition-colors active:scale-95 disabled:opacity-50 cursor-pointer"
                          >
                            <Plus className="size-3.5" />
                            <span>
                              {isSubmitting ? t("Adding...", "Adding...") : t("Add Service", "Add Service")}
                            </span>
                          </button>
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          <div className="rounded-[20px] border border-zinc-200/90 bg-white p-4 sm:p-5">
            <ServiceForm mode="create" values={values} errors={errors} onChange={change} />
          </div>
        )}
      </div>

      {/* Bottom Sticky Action */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-zinc-200/80 bg-white/95 backdrop-blur-md px-4 py-3">
        <div className="mx-auto max-w-3xl">
          {modeTab === "custom" ? (
            <button
              type="button"
              onClick={() => void submitCustom()}
              disabled={isSaving}
              className="flex w-full items-center justify-center gap-2 rounded-[13px] bg-[#0055FF] hover:bg-[#0044CC] py-3 text-xs font-extrabold text-white transition-colors active:scale-[0.98] disabled:opacity-60 cursor-pointer"
            >
              <Plus className="size-4" />
              {isSaving
                ? t("Submitting...", "Submitting...")
                : t("Submit for Admin Approval", "Submit for Admin Approval")}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => navigate({ to: partnerRoutes.services })}
              className="flex w-full items-center justify-center gap-2 rounded-[13px] border border-zinc-200 bg-[#F6F7F9] hover:bg-zinc-200/60 py-2.5 text-xs font-bold text-zinc-900 transition-colors cursor-pointer"
            >
              {t("Done · Back to Services", "Done · Back to Services")}
            </button>
          )}
        </div>
      </div>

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

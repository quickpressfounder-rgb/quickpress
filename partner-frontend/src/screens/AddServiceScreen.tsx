import { useNavigate } from "@tanstack/react-router";
import { Check, Clock, Layers, Plus, Search, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { Toaster } from "@/shared/ui/sonner";
import { fetchCategoryWiseMasterCatalog } from "@/api/partner/partner-services-api";
import {
  findMatchingPartnerService,
  toCatalogTemplate,
  type CatalogTemplate,
} from "../lib/catalog-helpers";

import { PartnerTopBar } from "../components/PartnerTopBar";
import {
  ServiceForm,
  emptyServiceForm,
  validateServiceForm,
  type ServiceFormErrors,
  type ServiceFormValues,
} from "../components/services/ServiceForm";
import { ServiceSuccessOverlay } from "../components/services/ServiceSuccessOverlay";
import { usePartnerServices } from "../context/PartnerServicesContext";
import { partnerRoutes } from "../navigation/partner-routes";
import { useLanguage } from "../lib/i18n";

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
          "✓ Service submitted for Admin approval! Admin verification ke baad live hogi.",
          "✓ Service submitted for Admin approval!",
        ),
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("Failed to add service", "Failed to add service"));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <main className="relative min-h-screen overflow-x-hidden bg-background">
      <div className="relative mx-auto w-full max-w-md md:max-w-3xl">
        <PartnerTopBar
          title={t("Add Service", "Add Service")}
          subtitle={t("Pick from Admin Catalog or create custom rate", "Pick from Admin Catalog or create custom rate")}
          onBack={() => navigate({ to: partnerRoutes.services })}
        />

        <div className="px-4 sm:px-5 pb-32 pt-4 space-y-4">
          {/* Admin Approval Notice */}
          <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-3.5 py-2.5 text-xs text-amber-950">
            <strong>{t("Admin Approval Required:", "Admin Approval Required:")}</strong>{" "}
            {t(
              "All added services stay in Pending Review until QuickPress Admin approves them to go live.",
              "All added services stay in Pending Review until QuickPress Admin approves them to go live.",
            )}
          </div>

          {/* Mode Tabs: Admin Catalog vs Custom Service */}
          <div className="grid grid-cols-2 gap-1 rounded-xl border border-zinc-200 bg-zinc-100 p-1">
            <button
              type="button"
              onClick={() => setModeTab("catalog")}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold transition-colors cursor-pointer ${
                modeTab === "catalog"
                  ? "bg-white text-zinc-950 shadow-2xs"
                  : "text-zinc-600 hover:text-zinc-950"
              }`}
            >
              <Layers className="size-3.5" />
              <span>{t("Admin Catalog", "Admin Catalog")} ({catalogItems.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setModeTab("custom")}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold transition-colors cursor-pointer ${
                modeTab === "custom"
                  ? "bg-white text-zinc-950 shadow-2xs"
                  : "text-zinc-600 hover:text-zinc-950"
              }`}
            >
              <Plus className="size-3.5" />
              <span>{t("Custom Service", "Custom Service")}</span>
            </button>
          </div>

          {modeTab === "catalog" ? (
            <div className="space-y-3">
              {/* Catalog Search Bar */}
              <div className="relative">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-zinc-400" />
                <input
                  type="text"
                  value={catalogSearch}
                  onChange={(e) => setCatalogSearch(e.target.value)}
                  placeholder={t("Search Admin catalog (e.g. Shirt, Blazer, Dry Clean)...", "Search Admin catalog...")}
                  className="h-10 w-full rounded-xl border border-zinc-200 bg-white pl-10 pr-8 text-xs font-medium text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-900 focus:outline-none"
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

              {/* Admin Category Filter Pills */}
              {categoryTabs.length > 1 ? (
                <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-1">
                  {categoryTabs.map((cat) => {
                    const active = selectedCategory === cat.id;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setSelectedCategory(cat.id)}
                        className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                          active
                            ? "bg-zinc-950 text-white"
                            : "border border-zinc-200 bg-white text-zinc-600 hover:border-zinc-300 hover:text-zinc-950"
                        }`}
                      >
                        {cat.label} ({cat.count})
                      </button>
                    );
                  })}
                </div>
              ) : null}

              {/* Catalog Items List */}
              {loadingCatalog ? (
                <div className="space-y-2.5">
                  {[1, 2, 3, 4].map((idx) => (
                    <div key={idx} className="h-24 rounded-2xl border border-zinc-200 bg-white animate-pulse" />
                  ))}
                </div>
              ) : filteredCatalog.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-zinc-200 bg-white p-8 text-center space-y-3">
                  <p className="text-xs font-semibold text-zinc-600">
                    {t("No matching services found in Admin Master Catalog.", "No matching services found in Admin Master Catalog.")}
                  </p>
                  <button
                    type="button"
                    onClick={() => setModeTab("custom")}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-950 px-4 py-2 text-xs font-bold text-white cursor-pointer"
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
                      existingMatch && (existingMatch.pendingApproval || existingMatch.approvalStatus === "pending"),
                    );
                    const isRejected = existingMatch?.approvalStatus === "rejected";
                    const isSubmitting = submittingCatalogId === tpl.id;
                    const priceDraft =
                      rateInputs[tpl.id] ?? (tpl.price > 0 ? String(Math.round(tpl.price)) : "");

                    return (
                      <div
                        key={tpl.id}
                        className="rounded-2xl border border-zinc-200 bg-white p-3.5 space-y-3"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="text-sm font-bold text-zinc-950 truncate">
                                {t(tpl.name, tpl.name)}
                              </h3>
                              <span className="rounded-md border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-[10px] font-semibold text-zinc-600">
                                {t(tpl.categoryName, tpl.categoryName)}
                              </span>
                            </div>
                            <p className="mt-1 line-clamp-1 text-xs text-zinc-500">
                              {t(tpl.description, tpl.description)}
                            </p>
                            <div className="mt-1.5 flex items-center gap-2 text-[11px] font-medium text-zinc-500">
                              <span className="inline-flex items-center gap-1">
                                <Clock className="size-3 text-zinc-400" />
                                {tpl.estimatedHours}h · /{t(tpl.unit, tpl.unit)}
                              </span>
                            </div>
                          </div>

                          {existingMatch ? (
                            <span
                              className={`shrink-0 inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[10px] font-bold ${
                                isPending
                                  ? "border-amber-300 bg-amber-50 text-amber-800"
                                  : isRejected
                                    ? "border-rose-300 bg-rose-50 text-rose-700"
                                    : "border-emerald-200 bg-emerald-50 text-emerald-700"
                              }`}
                            >
                              {isPending ? (
                                t("Pending Approval", "Pending Approval")
                              ) : isRejected ? (
                                t("Rejected", "Rejected")
                              ) : (
                                <>
                                  <Check className="size-3" />
                                  {t("Live", "Live")}
                                </>
                              )}
                            </span>
                          ) : null}
                        </div>

                        {!existingMatch ? (
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-zinc-100">
                            <div className="flex items-center gap-2">
                              <label className="flex items-center gap-1 rounded-xl border border-zinc-300 bg-zinc-50 px-2.5 py-1.5 text-xs font-bold text-zinc-900 focus-within:border-zinc-900 focus-within:bg-white">
                                <span className="text-zinc-500">₹</span>
                                <input
                                  type="number"
                                  min={1}
                                  placeholder={t("Your rate", "Your rate")}
                                  value={priceDraft}
                                  onChange={(e) =>
                                    setRateInputs((prev) => ({ ...prev, [tpl.id]: e.target.value }))
                                  }
                                  aria-label={`Store rate for ${tpl.name}`}
                                  className="w-20 bg-transparent text-xs font-bold text-zinc-950 outline-none tabular-nums"
                                />
                                <span className="text-[11px] font-medium text-zinc-500">
                                  /{tpl.unit}
                                </span>
                              </label>

                              <button
                                type="button"
                                onClick={() => handleCustomizeCatalogItem(tpl)}
                                className="rounded-xl border border-zinc-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                              >
                                {t("Edit details", "Edit details")}
                              </button>
                            </div>

                            <button
                              type="button"
                              disabled={isSubmitting}
                              onClick={() => void handleSubmitCatalogItem(tpl)}
                              className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-950 hover:bg-zinc-800 px-3.5 py-2 text-xs font-bold text-white transition-colors active:scale-95 disabled:opacity-50 cursor-pointer"
                            >
                              <Plus className="size-3.5" />
                              <span>
                                {isSubmitting ? t("Submitting...", "Submitting...") : t("Add for Approval", "Add for Approval")}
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
            <ServiceForm mode="create" values={values} errors={errors} onChange={change} />
          )}
        </div>

        {/* Sticky Bottom CTA */}
        <div className="glass-panel fixed inset-x-0 bottom-0 z-30 mx-auto w-full max-w-md px-5 pb-5 pt-3 md:max-w-3xl">
          {modeTab === "custom" ? (
            <button
              type="button"
              onClick={() => void submitCustom()}
              disabled={isSaving}
              className="ripple flex w-full items-center justify-center gap-2 rounded-2xl bg-primary px-4 py-3.5 text-sm font-black tracking-tight text-primary-foreground transition-all duration-300 active:scale-[0.98] disabled:opacity-60 cursor-pointer"
            >
              <Plus className="size-4" />
              {isSaving ? t("Submitting...", "Submitting...") : t("Submit for Admin Approval", "Submit for Admin Approval")}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => navigate({ to: partnerRoutes.services })}
              className="flex w-full items-center justify-center gap-2 rounded-2xl border border-zinc-200 bg-white px-4 py-3 text-xs font-bold text-zinc-900 hover:bg-zinc-50 transition-colors cursor-pointer"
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

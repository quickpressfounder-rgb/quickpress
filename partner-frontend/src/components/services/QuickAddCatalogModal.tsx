import {
  Check,
  Clock,
  Plus,
  Search,
  Shirt,
  Sparkles,
  X,
} from "lucide-react";
import { useMemo, useState, useEffect } from "react";
import { toast } from "sonner";
import { useNavigate } from "@tanstack/react-router";

import { usePartnerServices } from "../../context/PartnerServicesContext";
import { useLanguage } from "../../lib/i18n";
import { partnerRoutes } from "../../navigation/partner-routes";
import type { ServiceCategoryId } from "../../data/partner-services-mock";
import { fetchCategoryWiseMasterCatalog } from "@/api/partner/partner-services-api";

type CatalogTemplate = {
  id: string;
  masterServiceId?: string;
  name: string;
  category: ServiceCategoryId;
  categoryId?: string;
  categoryName: string;
  price: number;
  unit: "kg" | "piece" | "pair" | "fixed";
  estimatedHours: number;
  description: string;
};

// Strictly driven by live Admin Master Catalog API (zero hardcoded templates)
export const STANDARD_CATALOG: CatalogTemplate[] = [];

export function QuickAddCatalogModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const { services, addService } = usePartnerServices();
  const [search, setSearch] = useState("");
  const [addingId, setAddingId] = useState<string | null>(null);
  const [customPrices, setCustomPrices] = useState<Record<string, string>>({});
  const [catalogList, setCatalogList] = useState<CatalogTemplate[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState(true);

  useEffect(() => {
    let alive = true;
    setLoadingCatalog(true);
    fetchCategoryWiseMasterCatalog()
      .then(({ services: items }) => {
        if (!alive) return;
        const dynamicTemplates: CatalogTemplate[] = items.map((it) => {
          const rawCat = String(it.category || it.categoryTitle || "").toLowerCase();
          let category: ServiceCategoryId = "wash";
          if (
            [
              "wash",
              "dry-clean",
              "iron",
              "premium",
              "shoe-care",
              "curtain-care",
              "blanket-care",
              "carpet-care",
              "leather-care",
              "home-care",
            ].includes(rawCat)
          ) {
            category = rawCat as ServiceCategoryId;
          } else if (rawCat.includes("iron") && !rawCat.includes("wash")) category = "iron";
          else if (rawCat.includes("dry")) category = "dry-clean";
          else if (rawCat.includes("shoe") || rawCat.includes("sneaker")) category = "shoe-care";
          else if (rawCat.includes("curtain")) category = "curtain-care";
          else if (rawCat.includes("blanket") || rawCat.includes("bedding") || rawCat.includes("home")) category = "home-care";
          else if (rawCat.includes("carpet")) category = "carpet-care";
          else if (rawCat.includes("bag") || rawCat.includes("leather")) category = "leather-care";
          else if (rawCat.includes("ethnic") || rawCat.includes("bridal") || rawCat.includes("saree") || rawCat.includes("premium")) category = "premium";

          return {
            id: it.id,
            masterServiceId: it.id,
            name: it.name,
            category,
            ...(it.categoryId ? { categoryId: it.categoryId } : {}),
            categoryName: it.categoryTitle || it.category || "Wash & Fold",
            price: Number(it.price || 0),
            unit: (it.unit as any) || "piece",
            estimatedHours: it.defaultHours || 24,
            description: it.desc || "Professional platform service standard.",
          };
        });

        const map = new Map<string, CatalogTemplate>();
        for (const item of dynamicTemplates) {
          const dedupKey = `${(item.categoryName || item.category).toLowerCase()}::${item.name.trim().toLowerCase()}`;
          map.set(dedupKey, item);
        }
        setCatalogList(Array.from(map.values()));
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setLoadingCatalog(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const existingPairs = useMemo(
    () =>
      new Set(
        services.map((s) => `${String(s.category || "").trim().toLowerCase()}::${s.name.trim().toLowerCase()}`),
      ),
    [services],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return catalogList;
    return catalogList.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.categoryName.toLowerCase().includes(q) ||
        c.description.toLowerCase().includes(q),
    );
  }, [search, catalogList]);

  if (!open) return null;

  const handleAdd = async (tpl: CatalogTemplate) => {
    const rawEntered = customPrices[tpl.id];
    const chosenPrice = Math.round(Number(rawEntered !== undefined ? rawEntered : tpl.price));
    if (!Number.isFinite(chosenPrice) || chosenPrice <= 0) {
      toast.error(t("Please enter your store ₹ rate first.", "Please enter your store ₹ rate first."));
      return;
    }
    setAddingId(tpl.id);
    try {
      await addService({
        name: tpl.name,
        category: tpl.category,
        ...(tpl.categoryId ? { categoryId: tpl.categoryId } : {}),
        ...(tpl.masterServiceId ? { masterServiceId: tpl.masterServiceId } : {}),
        icon: "premium",
        description: tpl.description,
        price: chosenPrice,
        unit: tpl.unit,
        estimatedHours: tpl.estimatedHours,
        minOrderValue: chosenPrice,
        enabled: true,
        imageLabel: null,
      } as any);
      toast.success(
        t('Submitted "{name}" at ₹{price} for Admin approval!', { name: tpl.name, price: chosenPrice }, `Submitted "${tpl.name}" at ₹${chosenPrice} for Admin approval!`)
      );
    } catch (err) {
      toast.error(err instanceof Error ? t(err.message, err.message) : t("Failed to add service", "Failed to add service"));
    } finally {
      setAddingId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center">
      <button
        type="button"
        aria-label={t("Close", "Close")}
        onClick={onClose}
        className="animate-overlay-in absolute inset-0 bg-black/50 backdrop-blur-xs"
      />

      <div className="animate-sheet-up relative flex max-h-[85vh] w-full max-w-lg flex-col rounded-t-3xl border border-zinc-200 bg-white p-5 shadow-2xl sm:rounded-3xl">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-zinc-100">
          <div className="flex items-center gap-2">
            <span className="flex size-9 items-center justify-center rounded-2xl bg-amber-100 text-amber-900">
              <Sparkles className="size-4" />
            </span>
            <div>
              <h2 className="text-base font-black text-zinc-900">
                {t("Add Service to Rate Card", "Add Service to Rate Card")}
              </h2>
              <p className="text-[11px] font-medium text-zinc-500">
                {t(
                  "Set your own ₹ rate — activates after Admin approval",
                  "Set your own ₹ rate — activates after Admin approval"
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label={t("Close", "Close")}
            onClick={onClose}
            className="rounded-full p-2 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
          >
            <X className="size-4" />
          </button>
        </div>

        {/* Search & Custom Service CTA */}
        <div className="mt-3.5 space-y-2.5">
          <div className="relative">
            <Search className="absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-zinc-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t(
                "Search catalog services (e.g. Dry Clean, Iron, Shoes)...",
                "Search catalog services (e.g. Dry Clean, Iron, Shoes)..."
              )}
              className="h-10 w-full rounded-2xl border border-zinc-200 bg-zinc-50 pl-10 pr-4 text-xs font-bold text-zinc-900 placeholder:text-zinc-400 focus:border-amber-400 focus:bg-white focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={() => {
              onClose();
              navigate({ to: partnerRoutes.serviceNew });
            }}
            className="flex w-full items-center justify-between rounded-2xl border border-amber-300 bg-amber-50/70 px-3.5 py-2.5 text-xs font-black text-amber-950 transition-all hover:bg-amber-100 active:scale-[0.98]"
          >
            <span className="flex items-center gap-2">
              <Plus className="size-4 text-amber-700" />
              <span>
                {t("+ Create Custom Service (Custom Name / Rate)", "+ Create Custom Service (Custom Name / Rate)")}
              </span>
            </span>
            <span className="text-[10px] font-bold uppercase tracking-wider text-amber-700">
              {t("Open Form ›", "Open Form ›")}
            </span>
          </button>
        </div>

        {/* Catalog List */}
        <div className="no-scrollbar mt-3 flex-1 overflow-y-auto space-y-2.5 pr-1 py-1">
          {loadingCatalog ? (
            <p className="py-8 text-center text-xs font-semibold text-zinc-500">
              {t("Loading live catalog...", "Loading live catalog...")}
            </p>
          ) : filtered.length === 0 ? (
            <p className="py-8 text-center text-xs font-semibold text-zinc-500">
              {t("No matching services found in master catalog.", "No matching services found in master catalog.")}
            </p>
          ) : (
            filtered.map((tpl) => {
              const pairKey = `${String(tpl.category || "").toLowerCase()}::${tpl.name.trim().toLowerCase()}`;
              const catNameKey = `${String(tpl.categoryName || "").toLowerCase()}::${tpl.name.trim().toLowerCase()}`;
              const alreadyAdded = existingPairs.has(pairKey) || existingPairs.has(catNameKey);
              const isAdding = addingId === tpl.id;
              const priceDraft = customPrices[tpl.id] ?? (tpl.price > 0 ? String(tpl.price) : "");

              return (
                <div
                  key={tpl.id}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-zinc-200/90 bg-white p-3 shadow-2xs transition-all hover:border-amber-400/80"
                >
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-zinc-100 text-zinc-700">
                      <Shirt className="size-4.5 text-zinc-700" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h4 className="truncate text-xs font-black text-zinc-900">{t(tpl.name, tpl.name)}</h4>
                        <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-[9px] font-bold text-zinc-600">
                          {t(tpl.categoryName, tpl.categoryName)}
                        </span>
                      </div>
                      <p className="mt-0.5 line-clamp-1 text-[11px] font-medium text-zinc-500">
                        {t(tpl.description, tpl.description)}
                      </p>
                      <div className="mt-1.5 flex items-center gap-2 text-[10px] font-bold text-zinc-600">
                        <span className="flex items-center gap-1">
                          <Clock className="size-3 text-zinc-400" /> {tpl.estimatedHours}h · /{t(tpl.unit, tpl.unit)}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="shrink-0 flex items-center gap-2">
                    {alreadyAdded ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-bold text-emerald-700 border border-emerald-200">
                        <Check className="size-3" /> {t("Added", "Added")}
                      </span>
                    ) : (
                      <>
                        <label className="flex items-center gap-0.5 rounded-xl border border-zinc-300 bg-zinc-50 px-2 py-1 text-xs font-black text-zinc-900 focus-within:border-emerald-500 focus-within:bg-white">
                          <span className="text-zinc-500">₹</span>
                          <input
                            type="number"
                            min={1}
                            placeholder="Rate"
                            value={priceDraft}
                            onChange={(e) =>
                              setCustomPrices((prev) => ({ ...prev, [tpl.id]: e.target.value }))
                            }
                            className="w-12 bg-transparent text-xs font-black text-zinc-900 outline-none tabular-nums"
                            aria-label={`Rate for ${tpl.name}`}
                          />
                        </label>
                        <button
                          type="button"
                          disabled={isAdding}
                          onClick={() => handleAdd(tpl)}
                          className="flex items-center gap-1 rounded-full bg-amber-400 px-3 py-1.5 text-xs font-black text-zinc-950 shadow-xs transition-transform active:scale-95 hover:bg-amber-300 disabled:opacity-50"
                        >
                          <Plus className="size-3.5" strokeWidth={3} />
                          <span>{isAdding ? t("Adding...", "Adding...") : t("Add", "Add")}</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="mt-3 pt-3 border-t border-zinc-100 flex items-center justify-between text-[11px] text-zinc-500">
          <span>{t("Rates go live after Admin verification.", "Rates go live after Admin verification.")}</span>
          <button
            type="button"
            onClick={onClose}
            className="font-bold text-zinc-800 hover:text-zinc-950"
          >
            {t("Done", "Done")}
          </button>
        </div>
      </div>
    </div>
  );
}

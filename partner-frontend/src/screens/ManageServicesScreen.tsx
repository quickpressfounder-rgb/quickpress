import { useNavigate } from "@tanstack/react-router";
import { Layers, Plus, Search, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { fetchPartnerProfile } from "@/api/partner/partner-profile-api";
import { Toaster } from "@/shared/ui/sonner";
import { PullToRefresh } from "../components/dashboard/PullToRefresh";
import { PartnerLayout } from "../components/layout/PartnerLayout";
import { OfferSheet } from "../components/services/OfferSheet";
import { QuickAddCatalogModal } from "../components/services/QuickAddCatalogModal";
import { ServiceCard } from "../components/services/ServiceCard";
import { ServiceDetailsSheet } from "../components/services/ServiceDetailsSheet";
import { ServiceEmptyState } from "../components/services/ServiceEmptyState";
import { ServiceSuccessOverlay } from "../components/services/ServiceSuccessOverlay";
import {
  SERVICE_CATEGORIES,
  categoryLabel,
  type ServiceCategoryId,
} from "../data/partner-services-mock";
import {
  sortServices,
  usePartnerServices,
} from "../context/PartnerServicesContext";
import { usePartnerResource } from "../hooks/use-partner-resource";
import { useLanguage } from "../lib/i18n";
import { partnerRoutes } from "../navigation/partner-routes";

export function ManageServicesScreen() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const [mounted, setMounted] = useState(false);
  const { data: profile } = usePartnerResource(fetchPartnerProfile);
  const {
    services,
    offers,
    isLoading,
    isOffline,
    refresh,
    toggleService,
    offersFor,
    addOffer,
    removeOffer,
  } = usePartnerServices();

  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [query, setQuery] = useState("");
  const [detailsId, setDetailsId] = useState<string | null>(null);
  const [offerSheetOpen, setOfferSheetOpen] = useState(false);
  const [offerPresetId, setOfferPresetId] = useState<string | undefined>(undefined);
  const [catalogModalOpen, setCatalogModalOpen] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  const pendingCount = useMemo(
    () => services.filter((s) => s.pendingApproval || s.approvalStatus === "pending").length,
    [services],
  );
  const rejectedCount = useMemo(
    () => services.filter((s) => s.approvalStatus === "rejected").length,
    [services],
  );
  const trueLiveCount = useMemo(
    () =>
      services.filter(
        (s) =>
          s.enabled &&
          !s.pendingApproval &&
          s.approvalStatus !== "pending" &&
          s.approvalStatus !== "rejected",
      ).length,
    [services],
  );

  const activeCategories = useMemo(() => {
    const present = new Set<ServiceCategoryId>();
    for (const s of services) {
      if (s.category) present.add(s.category);
    }
    if (present.size === 0) {
      return SERVICE_CATEGORIES.slice(0, 4);
    }
    return SERVICE_CATEGORIES.filter((c) => present.has(c.id));
  }, [services]);

  const CATEGORY_TABS = useMemo(
    () => [
      { id: "all", label: `${t("All", "All")} (${services.length})` },
      ...(pendingCount > 0 ? [{ id: "pending", label: `${t("Pending", "Pending")} (${pendingCount})` }] : []),
      ...activeCategories.map((c) => ({ id: `cat:${c.id}`, label: t(c.label, categoryLabel(c.id)) })),
      { id: "offers", label: `${t("Offers", "Offers")} (${offers.length})` },
      {
        id: "paused",
        label: `${t("Paused", "Paused")} (${services.length - trueLiveCount - pendingCount - rejectedCount})`,
      },
      ...(rejectedCount > 0 ? [{ id: "rejected", label: `${t("Rejected", "Rejected")} (${rejectedCount})` }] : []),
    ],
    [services.length, pendingCount, rejectedCount, trueLiveCount, offers.length, activeCategories, t],
  );

  const visible = useMemo(() => {
    let list = services;
    if (categoryFilter === "paused") {
      list = list.filter(
        (s) => !s.enabled && !s.pendingApproval && s.approvalStatus !== "pending" && s.approvalStatus !== "rejected",
      );
    } else if (categoryFilter === "pending") {
      list = list.filter((s) => s.pendingApproval || s.approvalStatus === "pending");
    } else if (categoryFilter === "rejected") {
      list = list.filter((s) => s.approvalStatus === "rejected");
    } else if (categoryFilter === "offers") {
      list = list.filter((s) => offersFor(s.id).length > 0);
    } else if (categoryFilter.startsWith("cat:")) {
      const catId = categoryFilter.slice(4);
      list = list.filter((s) => s.category === catId);
    }

    const q = query.trim().toLowerCase();
    const filtered = q
      ? list.filter(
          (service) =>
            service.name.toLowerCase().includes(q) ||
            service.category?.toLowerCase().includes(q) ||
            service.description?.toLowerCase().includes(q),
        )
      : list;

    return sortServices(filtered, "popularity");
  }, [services, categoryFilter, query, offersFor]);

  const detailsService = services.find((service) => service.id === detailsId) ?? null;
  const isSearching = query.trim().length > 0 || categoryFilter !== "all";

  const resetSearch = () => {
    setQuery("");
    setCategoryFilter("all");
  };

  return (
    <PartnerLayout
      activeTab="services"
      title={t("Services & Rate Card", "Services & Rate Card")}
      subtitle={`${trueLiveCount} / ${services.length} ${t("live", "live")}`}
      searchQuery={query}
      onSearchChange={setQuery}
    >
      <div className="min-h-full bg-[#F6F7F9] pb-28 md:pb-12 text-zinc-950">
        {/* Unified Clean Sticky Header */}
        <header className="sticky top-0 md:top-14 z-30 border-b border-zinc-200/80 bg-white/95 backdrop-blur-md app-header-safe">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="flex h-14 items-center justify-between gap-3">
              <div className="min-w-0">
                <h1 className="truncate text-[15px] sm:text-base font-extrabold tracking-tight text-zinc-950">
                  {t("Services & Rate Card", "Services & Rate Card")}
                </h1>
                <p className="text-[11px] font-semibold text-zinc-500 tabular-nums truncate">
                  {mounted ? `${trueLiveCount} of ${services.length} live` : t("Loading...", "Loading...")}
                  {mounted && profile?.city ? ` · ${profile.city}` : ""}
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setCatalogModalOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-[#F6F7F9] hover:bg-zinc-200/60 px-3 py-2 text-[11.5px] font-bold text-zinc-900 transition-colors cursor-pointer"
                >
                  <Layers className="size-3.5" />
                  <span className="hidden xs:inline">{t("Catalog", "Catalog")}</span>
                </button>
                <button
                  type="button"
                  onClick={() => navigate({ to: partnerRoutes.serviceNew })}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0055FF] hover:bg-[#0044CC] px-3.5 py-2 text-[11.5px] font-extrabold text-white transition-colors cursor-pointer"
                >
                  <Plus className="size-3.5" strokeWidth={2.5} />
                  <span>{t("Add Service", "Add Service")}</span>
                </button>
              </div>
            </div>

            {/* Search & Pill Filters */}
            <div className="space-y-2.5 pb-2.5 pt-0.5">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 size-3.5 -translate-y-1/2 text-zinc-400" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t(
                    "Search laundry service, category, or garment...",
                    "Search laundry service, category, or garment...",
                  )}
                  className="h-9.5 w-full rounded-xl border border-zinc-200 bg-[#F6F7F9] pl-9 pr-8 text-xs font-medium text-zinc-950 placeholder:text-zinc-400 focus:border-[#0055FF] focus:bg-white focus:outline-none"
                />
                {query ? (
                  <button
                    type="button"
                    onClick={() => setQuery("")}
                    aria-label="Clear search"
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 cursor-pointer"
                  >
                    <X className="size-3.5" />
                  </button>
                ) : null}
              </div>

              <nav className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
                {CATEGORY_TABS.map((cat) => {
                  const isActive = categoryFilter === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setCategoryFilter(cat.id)}
                      className={`shrink-0 rounded-full px-3.5 py-1.5 text-[11.5px] font-bold transition-all cursor-pointer tabular-nums ${
                        isActive
                          ? "bg-[#0055FF] text-white shadow-[0_3px_10px_-2px_rgba(0,85,255,0.35)]"
                          : "bg-[#F6F7F9] text-zinc-600 hover:text-zinc-950 hover:bg-zinc-200/60"
                      }`}
                    >
                      {cat.label}
                    </button>
                  );
                })}
              </nav>
            </div>
          </div>
        </header>

        {/* Unified Responsive Grid */}
        <div className="mx-auto w-full max-w-6xl px-4 py-4 sm:px-6 sm:py-6">
          <PullToRefresh onRefresh={refresh}>
            {!mounted || isLoading ? (
              <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
                {[1, 2, 3, 4, 5, 6].map((i) => (
                  <div
                    key={i}
                    className="h-36 animate-pulse rounded-[20px] border border-zinc-200/80 bg-white p-4"
                  />
                ))}
              </div>
            ) : isOffline ? (
              <ServiceEmptyState variant="offline" onAction={() => void refresh()} />
            ) : visible.length === 0 ? (
              <ServiceEmptyState
                variant={isSearching ? "no-results" : "no-services"}
                onAction={
                  isSearching ? resetSearch : () => navigate({ to: partnerRoutes.serviceNew })
                }
              />
            ) : (
              <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
                {visible.map((svc, idx) => (
                  <ServiceCard
                    key={svc.id}
                    service={svc}
                    offers={offersFor(svc.id)}
                    index={idx}
                    onToggle={() => {
                      const wasEnabled = svc.enabled;
                      void toggleService(svc.id)
                        .then(() => {
                          toast.success(`${svc.name} ${wasEnabled ? "paused" : "is now live"}`);
                        })
                        .catch((err) => toast.error(err?.message || "Failed to update status"));
                    }}
                    onEdit={() =>
                      navigate({
                        to: partnerRoutes.serviceEdit,
                        params: { serviceId: svc.id },
                      })
                    }
                    onAddOffer={() => {
                      setOfferPresetId(svc.id);
                      setOfferSheetOpen(true);
                    }}
                    onOpenDetails={(s) => setDetailsId(s.id)}
                  />
                ))}
              </div>
            )}
          </PullToRefresh>
        </div>
      </div>

      {offerSheetOpen ? (
        <OfferSheet
          services={services}
          {...(offerPresetId ? { presetServiceId: offerPresetId } : {})}
          onClose={() => {
            setOfferSheetOpen(false);
            setOfferPresetId(undefined);
          }}
          onCreate={async (offer) => {
            await addOffer(offer);
            setOfferSheetOpen(false);
            setOfferPresetId(undefined);
            setSuccess(`Offer "${offer.title}" saved to store`);
          }}
        />
      ) : null}

      <ServiceDetailsSheet
        service={detailsService}
        open={Boolean(detailsService)}
        offers={detailsService ? offersFor(detailsService.id) : []}
        onClose={() => setDetailsId(null)}
        onRemoveOffer={async (offerId) => {
          try {
            await removeOffer(offerId);
            toast.success(t("Offer removed", "Offer removed"));
          } catch (err) {
            toast.error(err instanceof Error ? err.message : t("Failed to remove offer", "Failed to remove offer"));
          }
        }}
        onEdit={() => {
          if (detailsService) {
            const id = detailsService.id;
            setDetailsId(null);
            navigate({
              to: partnerRoutes.serviceEdit,
              params: { serviceId: id },
            });
          }
        }}
      />

      <QuickAddCatalogModal open={catalogModalOpen} onClose={() => setCatalogModalOpen(false)} />
      <ServiceSuccessOverlay message={success} onDone={() => setSuccess(null)} />
      <Toaster />
    </PartnerLayout>
  );
}

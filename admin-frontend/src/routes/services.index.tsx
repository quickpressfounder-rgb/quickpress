import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bike,
  Building2,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Layers,
  LayoutGrid,
  List,
  MapPin,
  PauseCircle,
  Pencil,
  Phone,
  PlayCircle,
  RefreshCw,
  Search,
  Store,
  Tag,
  Trash2,
  UploadCloud,
  Users,
  XCircle,
  Zap,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/shared/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/dialog";
import { Input } from "@/shared/ui/input";
import { Label } from "@/shared/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/shared/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/shared/ui/sheet";
import { Tabs, TabsList, TabsTrigger } from "@/shared/ui/tabs";
import { AdminShell } from "../components/AdminShell";
import { DataTable, StatusPill } from "../components/AdminUI";
import { AnimatedCounter } from "../components/ui/AnimatedCounter";
import { PageHeaderBar, PanelCard, TappableKpiTile } from "../components/layout/PagePrimitives";
import { ServicesFilterToolbar } from "../components/services/ServicesFilterToolbar";
import { ServicesLeaderboardsAndCharts } from "../components/services/ServicesLeaderboardsAndCharts";
import {
  approvePartnerRequest,
  bulkServiceAction,
  DEFAULT_SERVICES_FILTERS,
  deleteCategory,
  fetchCategoryIntelligence,
  fetchPartnerApprovalRequests,
  fetchPartnerServices,
  fetchServiceCategories,
  fetchServicesCommand,
  promoteRecordedService,
  rejectPartnerRequest,
  syncMasterServiceToPartners,
  togglePartnerServiceStatus,
  toggleServiceStatus,
  updatePartnerServiceRate,
  type CategoryIntelligence,
  type PartnerApprovalRequest,
  type PartnerServiceRow,
  type ServiceIntelligence,
  type ServicesFilters,
} from "../api/services";
import { fetchPartners } from "../api/partners";
import { exportCsvData } from "../lib/crm-pdf-export";
import { formatServiceInr, SERVICES_KPI_LIST, type ServicesKpiKey } from "../lib/services-kpis";
import { adminHead } from "../lib/head";
import { requireAdminSession } from "../lib/require-admin-session";
import { CategoryManagementGrid, CategoryTrackerStrip } from "./-category-tracker-panel";
import { Service360Workspace } from "./-service-360-workspace";
import {
  CreateOrEditCategoryDialog,
  CreateServiceDialog,
  DeleteCascadeConfirmDialog,
  EditPartnerRateDialog,
  EditServiceDialog,
  PartnerAdoptionModal,
} from "./-service-dialogs";
import { ServiceCategoryIcon } from "./-service-icons";

export const Route = createFileRoute("/services/")({
  beforeLoad: requireAdminSession,
  head: () =>
    adminHead(
      "Services & Category Intelligence",
      "Full recorded services, top selling areas/PINs, partner store rate cards, rider matrix & Service 360°."
    ),
  component: ServicesPage,
});

function ServicesPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [filters, setFilters] = useState<ServicesFilters>(DEFAULT_SERVICES_FILTERS);
  const [debouncedQ, setDebouncedQ] = useState(filters.q);
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(filters.q), 200);
    return () => clearTimeout(t);
  }, [filters.q]);

  const effectiveFilters = useMemo(
    () => ({ ...filters, q: debouncedQ }),
    [filters, debouncedQ]
  );

  const [showComparison, setShowComparison] = useState(true);
  const [activeTab, setActiveTab] = useState<
    "services" | "categories" | "partner_rates" | "service_approvals" | "leaderboards"
  >("services");
  const [sortBy, setSortBy] = useState<"revenue" | "orders" | "units" | "customers" | "adoption" | "name">("revenue");
  const [viewMode, setViewMode] = useState<"table" | "grid">("table");

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [drawerService, setDrawerService] = useState<ServiceIntelligence | null>(null);
  const [adoptingService, setAdoptingService] = useState<ServiceIntelligence | null>(null);
  const [editingMasterService, setEditingMasterService] = useState<ServiceIntelligence | null>(null);
  const [deletingMasterService, setDeletingMasterService] = useState<ServiceIntelligence | null>(null);
  const [editingCategory, setEditingCategory] = useState<CategoryIntelligence | null>(null);

  const [partnerRateSearch, setPartnerRateSearch] = useState("");
  const [partnerCityFilter, setPartnerCityFilter] = useState("all");
  const [editingPartnerService, setEditingPartnerService] = useState<PartnerServiceRow | null>(null);
  const [syncingServiceId, setSyncingServiceId] = useState<string | null>(null);

  const [approvalSearch, setApprovalSearch] = useState("");
  const [rejectingRequest, setRejectingRequest] = useState<PartnerApprovalRequest | null>(null);
  const [rejectReasonInput, setRejectReasonInput] = useState("");

  const commandQuery = useQuery({
    queryKey: ["admin", "services", "command", effectiveFilters],
    queryFn: () => fetchServicesCommand(effectiveFilters),
    placeholderData: keepPreviousData,
    staleTime: 20000,
  });

  const catIntelQuery = useQuery({
    queryKey: ["admin", "services", "categories-intelligence"],
    queryFn: fetchCategoryIntelligence,
  });
  const categoriesQuery = useQuery({ queryKey: ["admin", "service-categories"], queryFn: fetchServiceCategories });
  const partnerServicesQuery = useQuery({ queryKey: ["admin", "partner-services"], queryFn: () => fetchPartnerServices() });
  const partnersQuery = useQuery({ queryKey: ["admin", "partners"], queryFn: () => fetchPartners() });
  const approvalsQuery = useQuery({
    queryKey: ["admin", "partner-approvals"],
    queryFn: () => fetchPartnerApprovalRequests("pending"),
  });

  const cmd = commandQuery.data;
  const sm = cmd?.summary;
  const allServices = cmd?.services || [];
  const categoryIntelligence = catIntelQuery.data ?? [];
  const allCategories = categoriesQuery.data ?? [];
  const allPartnerServices = partnerServicesQuery.data ?? [];
  const allPartners = Array.isArray(partnersQuery.data) ? partnersQuery.data : [];
  const allApprovals = approvalsQuery.data ?? [];

  const serviceApprovals = useMemo(
    () => allApprovals.filter((r) => r.requestType === "service_create" || r.requestType === "service_update"),
    [allApprovals]
  );

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ["admin", "services"] });
    void queryClient.invalidateQueries({ queryKey: ["admin", "service-categories"] });
    void queryClient.invalidateQueries({ queryKey: ["admin", "partner-services"] });
    void queryClient.invalidateQueries({ queryKey: ["admin", "partner-approvals"] });
  };

  const statusToggleMutation = useMutation({
    mutationFn: ({ id, nextStatus }: { id: string; nextStatus: "Active" | "Inactive" }) =>
      toggleServiceStatus(id, nextStatus),
    onSuccess: (_, vars) => {
      toast.success(`Service marked ${vars.nextStatus}`);
      invalidateAll();
    },
    onError: () => toast.error("Promote order-recorded service to Master Catalog before toggling."),
  });

  const promoteMutation = useMutation({
    mutationFn: (srv: ServiceIntelligence) =>
      promoteRecordedService({
        name: srv.name,
        category: srv.category,
        unit: srv.unit,
        price: srv.priceSpread?.avg || srv.basePrice || 0,
        turnaroundHours: srv.turnaroundHours || 24,
        syncToPartners: false,
      }),
    onSuccess: (res) => {
      toast.success(res.alreadyMaster ? "Already in Master Catalog." : "Service promoted to Master Catalog!");
      invalidateAll();
    },
    onError: () => toast.error("Failed to promote service."),
  });

  const bulkMutation = useMutation({
    mutationFn: ({ action, overridePrice = false }: { action: "activate" | "deactivate" | "sync" | "delete"; overridePrice?: boolean }) =>
      bulkServiceAction(selectedIds, action, overridePrice),
    onSuccess: (res) => {
      toast.success(`Bulk ${res.action} completed across ${res.processed} service(s).`);
      setSelectedIds([]);
      invalidateAll();
    },
    onError: () => toast.error("Bulk action failed."),
  });

  const syncToPartnersMutation = useMutation({
    mutationFn: ({ serviceId, overridePrice }: { serviceId: string; overridePrice: boolean }) =>
      syncMasterServiceToPartners(serviceId, overridePrice),
    onSuccess: (res) => {
      toast.success(
        `Synced "${res.serviceName}": ${res.created} store rate card(s) added, ${res.updated} updated.`
      );
      setSyncingServiceId(null);
      invalidateAll();
    },
    onError: () => {
      toast.error("Failed to sync service to partner stores.");
      setSyncingServiceId(null);
    },
  });

  const partnerStatusMutation = useMutation({
    mutationFn: ({ serviceId, action }: { serviceId: string; action: "activate" | "suspend" | "disable" | "enable" }) =>
      togglePartnerServiceStatus(serviceId, action),
    onSuccess: () => {
      toast.success("Partner store rate card updated!");
      invalidateAll();
    },
    onError: () => toast.error("Action failed."),
  });

  const partnerRateEditMutation = useMutation({
    mutationFn: ({ serviceId, payload }: { serviceId: string; payload: { price?: number; turnaroundHours?: number } }) =>
      updatePartnerServiceRate(serviceId, payload),
    onSuccess: () => {
      toast.success("Store service rate saved!");
      setEditingPartnerService(null);
      invalidateAll();
    },
    onError: () => toast.error("Failed to save store rate."),
  });

  const deleteCatMutation = useMutation({
    mutationFn: (id: string) => deleteCategory(id),
    onSuccess: () => {
      toast.success("Category removed from Admin & catalog feeds.");
      invalidateAll();
    },
    onError: () => toast.error("Failed to delete category."),
  });

  const approveApprovalMutation = useMutation({
    mutationFn: (requestId: string) => approvePartnerRequest(requestId),
    onSuccess: () => {
      toast.success("Partner service request approved and published!");
      invalidateAll();
    },
    onError: () => toast.error("Failed to approve request."),
  });

  const rejectApprovalMutation = useMutation({
    mutationFn: ({ requestId, reason }: { requestId: string; reason: string }) => rejectPartnerRequest(requestId, reason),
    onSuccess: () => {
      toast.success("Request rejected with feedback.");
      setRejectingRequest(null);
      setRejectReasonInput("");
      invalidateAll();
    },
    onError: () => toast.error("Failed to reject request."),
  });

  const sortedServices = useMemo(() => {
    const copy = [...allServices];
    copy.sort((a, b) => {
      if (sortBy === "revenue") return b.financials.grossRevenue - a.financials.grossRevenue;
      if (sortBy === "orders") return b.financials.totalOrders - a.financials.totalOrders;
      if (sortBy === "units") return Number(b.unitsSold || 0) - Number(a.unitsSold || 0);
      if (sortBy === "customers") return Number(b.uniqueCustomersCount || 0) - Number(a.uniqueCustomersCount || 0);
      if (sortBy === "adoption") return (b.partnerAdoptionRate ?? 0) - (a.partnerAdoptionRate ?? 0);
      return a.name.localeCompare(b.name);
    });
    return copy;
  }, [allServices, sortBy]);

  const filteredPartnerRates = useMemo(() => {
    return allPartnerServices.filter((p) => {
      if (partnerRateSearch) {
        const q = partnerRateSearch.toLowerCase();
        if (
          !p.partnerName.toLowerCase().includes(q) &&
          !p.name.toLowerCase().includes(q) &&
          !p.city.toLowerCase().includes(q)
        )
          return false;
      }
      if (partnerCityFilter !== "all" && p.city !== partnerCityFilter) return false;
      return true;
    });
  }, [allPartnerServices, partnerRateSearch, partnerCityFilter]);

  const filteredServiceApprovals = useMemo(() => {
    return serviceApprovals.filter((r) => {
      if (!approvalSearch) return true;
      const q = approvalSearch.toLowerCase();
      return (
        (r.businessName || "").toLowerCase().includes(q) ||
        String(r.requestedChanges?.["name"] || "").toLowerCase().includes(q) ||
        (r.partnerId || "").toLowerCase().includes(q)
      );
    });
  }, [serviceApprovals, approvalSearch]);

  const uniqueCities = useMemo(() => {
    const set = new Set(allPartnerServices.map((p) => p.city).filter((c) => c && c !== "—"));
    return Array.from(set).sort();
  }, [allPartnerServices]);

  const toggleSelected = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const openKpiPage = (kpiKey: ServicesKpiKey) => {
    void navigate({
      to: "/services/kpi/$kpiKey" as any,
      params: { kpiKey } as any,
      search: {
        timeframe: filters.timeframe,
        dateFrom: filters.dateFrom || undefined,
        dateTo: filters.dateTo || undefined,
        city: filters.city !== "all" ? filters.city : undefined,
        pincode: filters.pincode !== "all" ? filters.pincode : undefined,
        category: filters.category !== "all" ? filters.category : undefined,
        partnerId: filters.partnerId !== "all" ? filters.partnerId : undefined,
      } as any,
    });
  };

  const renderKpiValue = (key: ServicesKpiKey) => {
    if (!sm) return "—";
    if (key === "total_services") return <AnimatedCounter value={sm.totalServices} />;
    if (key === "service_gmv") return <AnimatedCounter value={sm.serviceGmv} format="inr" />;
    if (key === "units_sold") return <AnimatedCounter value={sm.unitsSold} />;
    if (key === "unique_customers") return <AnimatedCounter value={sm.uniqueCustomers} />;
    if (key === "best_service") return sm.bestServiceName || "—";
    if (key === "top_area_pin") return sm.topAreaLabel || "—";
    if (key === "top_partner") return sm.topPartnerName || "—";
    return sm.topRiderName || "—";
  };

  const renderKpiSubtext = (key: ServicesKpiKey): string => {
    if (!sm) return "Loading...";
    if (key === "total_services") return `${sm.masterServices} Master · ${sm.recordedUnlinkedServices} Order-Recorded`;
    if (key === "service_gmv") return `Comm ${formatServiceInr(sm.platformCommission)} (${sm.marginPct}%)`;
    if (key === "units_sold") return `Across ${sm.totalOrders} orders (${sm.deliveredOrders} delivered)`;
    if (key === "unique_customers") return `${sm.repeatCustomers} repeat buyers (${sm.repeatRatePct}%)`;
    if (key === "best_service") return `${formatServiceInr(sm.bestServiceGmv)} · ${sm.bestServiceUnits} units`;
    if (key === "top_area_pin") return `${formatServiceInr(sm.topAreaGmv)} · ${sm.topAreaOrders} orders`;
    if (key === "top_partner") return `${formatServiceInr(sm.topPartnerGmv)} · ${sm.topPartnerOrders} orders`;
    return `${sm.topRiderOrders} orders · ${sm.topRiderUnits} units`;
  };

  const facets = cmd?.facets || { cities: [], pincodes: [], categories: [], partners: [] };

  return (
    <AdminShell
      title="Services Command Center"
      subtitle="Full recorded catalog intelligence, top areas & pincodes, store partners, captains & Service 360°."
    >
      <div className="space-y-5">
        <PageHeaderBar
          eyebrow="Stores & Catalog"
          title="Services & Full Recorded Sales Intelligence"
          description="Unified across Master Catalog, Partner Store Rate Cards & Real Customer Order Line Items."
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-2 h-8 rounded-lg border border-[#d5d7da] bg-white px-2.5 text-xs font-medium text-[#171717]">
                <span className="text-[#717680]">Comparison:</span>
                <button
                  type="button"
                  onClick={() => setShowComparison((v) => !v)}
                  className="font-semibold text-[#286cf0] cursor-pointer"
                >
                  {showComparison ? "On" : "Off"}
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  void commandQuery.refetch();
                  void catIntelQuery.refetch();
                  void partnerServicesQuery.refetch();
                  toast.success("Services telemetry refreshed!");
                }}
                disabled={commandQuery.isRefetching}
                className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
              >
                <RefreshCw className={`size-3.5 ${commandQuery.isRefetching ? "animate-spin" : ""}`} />
                Refresh
              </button>
              <button
                type="button"
                onClick={() =>
                  exportCsvData(
                    "quickpress_services_recorded",
                    sortedServices.map((s) => ({
                      ServiceID: s.id,
                      Name: s.name,
                      Category: s.category,
                      Source: s.sourceType || "Master Catalog",
                      Unit: s.unit,
                      UnitsSold: s.unitsSold || 0,
                      UniqueCustomers: s.uniqueCustomersCount || 0,
                      Orders: s.financials.totalOrders,
                      GMV: s.financials.grossRevenue,
                      Commission: s.financials.platformCommission,
                      TopPin: s.topAreaPin || "—",
                      TopPartner: s.topPartnerName || "—",
                      TopRider: s.topRiderName || "—",
                      Rating: s.avgRating || 5,
                      Status: s.status,
                    }))
                  )
                }
                disabled={sortedServices.length === 0}
                className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] disabled:opacity-50 cursor-pointer"
              >
                <Download className="size-3.5" />
                Export CSV
              </button>
              <CreateOrEditCategoryDialog />
              <CreateServiceDialog categories={allCategories} />
            </div>
          }
        />

        {/* Global Filters */}
        <ServicesFilterToolbar
          filters={filters}
          cities={facets.cities}
          pincodes={facets.pincodes}
          categories={facets.categories}
          partners={facets.partners}
          onChange={setFilters}
          onReset={() => setFilters(DEFAULT_SERVICES_FILTERS)}
        />

        {/* 8 Tappable Eyris KPI Cards -> Dedicated Full Pages */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {SERVICES_KPI_LIST.map((k) => {
            const Icon = k.icon;
            return (
              <TappableKpiTile
                key={k.key}
                label={k.label}
                value={renderKpiValue(k.key)}
                subtext={renderKpiSubtext(k.key)}
                showComparison={showComparison}
                icon={<Icon className="size-5" />}
                onClick={() => openKpiPage(k.key)}
              />
            );
          })}
        </div>

        {/* Eyris Charts + Top Services + Top Area PIN + Top Partners & Riders Leaderboards */}
        <ServicesLeaderboardsAndCharts
          data={cmd}
          loading={commandQuery.isLoading}
          onSelectPincode={(c, pin) => setFilters((prev) => ({ ...prev, city: c, pincode: pin }))}
        />

        {/* Category-Wise Live Tracker */}
        <CategoryTrackerStrip
          categories={categoryIntelligence}
          selectedCategoryId={filters.category}
          onSelectCategory={(cat) => {
            setFilters((prev) => ({ ...prev, category: cat }));
            setActiveTab("services");
          }}
          onOpenManageTab={() => setActiveTab("categories")}
        />

        {/* Master Catalog, Rate Cards, Approvals & Matrices */}
        <PanelCard
          title="Recorded Services Directory & Catalog Governance"
          description="Click any service row to open Service 360° or promote recorded order items into Master Catalog"
          actions={
            <span className="text-xs font-medium text-[#717680] inline-flex items-center gap-1.5">
              <Layers className="size-3.5 text-[#286cf0]" />
              {sortedServices.length} Recorded Services
            </span>
          }
        >
          <div className="space-y-4">
            <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as typeof activeTab)}>
              <TabsList className="bg-[#f5f5f5] border border-[#e5e5e5] p-1 rounded-lg flex-wrap h-auto">
                <TabsTrigger value="services" className="text-xs font-medium rounded-md data-[state=active]:bg-white data-[state=active]:text-[#171717]">
                  Recorded Services ({sortedServices.length})
                </TabsTrigger>
                <TabsTrigger value="categories" className="text-xs font-medium rounded-md data-[state=active]:bg-white data-[state=active]:text-[#171717]">
                  <Tag className="size-3.5 mr-1.5" />
                  Categories ({categoryIntelligence.length || allCategories.length})
                </TabsTrigger>
                <TabsTrigger value="partner_rates" className="text-xs font-medium rounded-md data-[state=active]:bg-white data-[state=active]:text-[#171717]">
                  <Building2 className="size-3.5 mr-1.5" />
                  Partner Rate Cards ({allPartnerServices.length})
                </TabsTrigger>
                <TabsTrigger value="service_approvals" className="text-xs font-medium rounded-md data-[state=active]:bg-white data-[state=active]:text-[#171717]">
                  <Clock className="size-3.5 mr-1.5" />
                  Approvals {serviceApprovals.length > 0 ? `(${serviceApprovals.length})` : ""}
                </TabsTrigger>
                <TabsTrigger value="leaderboards" className="text-xs font-medium rounded-md data-[state=active]:bg-white data-[state=active]:text-[#171717]">
                  <Users className="size-3.5 mr-1.5" />
                  Customer &amp; Rider Matrix
                </TabsTrigger>
              </TabsList>
            </Tabs>

            {/* TAB 1: FULL RECORDED SERVICES */}
            {activeTab === "services" && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Select value={sortBy} onValueChange={(v) => setSortBy(v as typeof sortBy)}>
                      <SelectTrigger className="h-8 w-48 rounded-lg border-[#d5d7da] bg-white text-xs text-[#171717] font-medium">
                        <SelectValue placeholder="Sort order" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="revenue">Sort: GMV High → Low</SelectItem>
                        <SelectItem value="units">Sort: Units Sold High → Low</SelectItem>
                        <SelectItem value="customers">Sort: Customers High → Low</SelectItem>
                        <SelectItem value="orders">Sort: Orders High → Low</SelectItem>
                        <SelectItem value="adoption">Sort: Store Coverage %</SelectItem>
                        <SelectItem value="name">Sort: Name (A - Z)</SelectItem>
                      </SelectContent>
                    </Select>

                    {selectedIds.length > 0 && (
                      <div className="flex items-center gap-1.5 rounded-lg border border-[#286cf0]/30 bg-[#286cf0]/5 px-2.5 py-1">
                        <span className="text-[11px] font-semibold text-[#171717]">{selectedIds.length} Selected:</span>
                        <Button size="sm" variant="outline" disabled={bulkMutation.isPending} onClick={() => bulkMutation.mutate({ action: "activate" })} className="h-7 rounded-md bg-white text-[11px]">
                          Activate
                        </Button>
                        <Button size="sm" variant="outline" disabled={bulkMutation.isPending} onClick={() => bulkMutation.mutate({ action: "deactivate" })} className="h-7 rounded-md bg-white text-[11px]">
                          Pause
                        </Button>
                        <Button size="sm" variant="outline" disabled={bulkMutation.isPending} onClick={() => bulkMutation.mutate({ action: "sync" })} className="h-7 rounded-md bg-white text-[11px] text-[#286cf0]">
                          Sync Stores
                        </Button>
                        <Button size="sm" variant="outline" disabled={bulkMutation.isPending} onClick={() => bulkMutation.mutate({ action: "delete" })} className="h-7 rounded-md bg-white text-[11px] text-[#eb4137]">
                          Delete
                        </Button>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-1 rounded-lg border border-[#e5e5e5] bg-[#f5f5f5] p-0.5">
                    <button
                      type="button"
                      onClick={() => setViewMode("table")}
                      className={`flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer ${
                        viewMode === "table" ? "bg-white text-[#171717] shadow-2xs" : "text-[#717680]"
                      }`}
                    >
                      <List className="size-3.5" /> Table
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode("grid")}
                      className={`flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer ${
                        viewMode === "grid" ? "bg-white text-[#171717] shadow-2xs" : "text-[#717680]"
                      }`}
                    >
                      <LayoutGrid className="size-3.5" /> Cards
                    </button>
                  </div>
                </div>

                {viewMode === "grid" ? (
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 tabular-nums">
                    {sortedServices.map((s) => (
                      <div
                        key={s.id}
                        onClick={() =>
                          void navigate({
                            to: "/services/$serviceId",
                            params: { serviceId: s.id },
                          })
                        }
                        className="rounded-lg border border-[#e5e5e5] bg-white p-4 hover:border-[#286cf0] cursor-pointer flex flex-col justify-between gap-3 transition-colors"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-[#e5e5e5] bg-[#fafafa] text-[#286cf0]">
                              <ServiceCategoryIcon icon={s.icon} category={s.category} className="size-5" />
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-[#171717] truncate">{s.name}</p>
                              <p className="text-[11px] text-[#717680] truncate">
                                {s.category} · {s.sourceType || "Master Catalog"}
                              </p>
                            </div>
                          </div>
                          <StatusPill value={s.status} />
                        </div>

                        <div className="grid grid-cols-4 gap-2 rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-2.5 text-center">
                          <div>
                            <p className="text-[10px] text-[#717680]">Units</p>
                            <p className="text-xs font-semibold text-[#171717]">{s.unitsSold || 0}</p>
                          </div>
                          <div>
                            <p className="text-[10px] text-[#717680]">Buyers</p>
                            <p className="text-xs font-semibold text-[#171717]">{s.uniqueCustomersCount || 0}</p>
                          </div>
                          <div>
                            <p className="text-[10px] text-[#717680]">Orders</p>
                            <p className="text-xs font-semibold text-[#171717]">{s.financials.totalOrders}</p>
                          </div>
                          <div>
                            <p className="text-[10px] text-[#717680]">GMV</p>
                            <p className="text-xs font-semibold text-[#00a85b]">{formatServiceInr(s.financials.grossRevenue)}</p>
                          </div>
                        </div>

                        <div className="text-[11px] text-[#717680] flex items-center justify-between gap-2">
                          <span className="truncate">Top PIN: <strong className="text-[#171717]">{s.topAreaPin || "—"}</strong></span>
                          <span className="truncate">Rider: <strong className="text-[#171717]">{s.topRiderName || "—"}</strong></span>
                        </div>

                        <div className="flex items-center justify-between gap-1.5 pt-1 border-t border-[#e5e5e5]" onClick={(e) => e.stopPropagation()}>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => navigate({ to: "/services/$serviceId", params: { serviceId: s.id } })}
                            className="h-7 rounded-md border-[#d5d7da] bg-white text-[11px] font-medium text-[#171717]"
                          >
                            <ExternalLink className="size-3 mr-1" /> Service 360°
                          </Button>
                          {s.canPromoteToMaster ? (
                            <Button
                              size="sm"
                              onClick={() => promoteMutation.mutate(s)}
                              className="h-7 rounded-md bg-[#286cf0] text-[11px] font-medium text-white"
                            >
                              <UploadCloud className="size-3 mr-1" /> Promote
                            </Button>
                          ) : (
                            <div className="flex items-center gap-1">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => setEditingMasterService(s)}
                                className="h-7 rounded-md border-[#d5d7da] bg-white text-[11px]"
                              >
                                <Pencil className="size-3" />
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => setDeletingMasterService(s)}
                                className="h-7 rounded-md border-[#eb4137]/30 bg-white text-[11px] text-[#eb4137]"
                              >
                                <Trash2 className="size-3" />
                              </Button>
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <DataTable
                    loading={commandQuery.isLoading}
                    rows={sortedServices}
                    onRowClick={(row) =>
                      void navigate({
                        to: "/services/$serviceId",
                        params: { serviceId: row.id },
                      })
                    }
                    emptyMessage="No recorded services match the active filter."
                    columns={[
                      {
                        key: "select",
                        label: "Pick",
                        render: (s) => (
                          <input
                            type="checkbox"
                            disabled={Boolean(s.canPromoteToMaster)}
                            checked={selectedIds.includes(s.id)}
                            onClick={(e) => e.stopPropagation()}
                            onChange={() => toggleSelected(s.id)}
                            aria-label={`Select ${s.name}`}
                          />
                        ),
                      },
                      {
                        key: "name",
                        label: "Service & Source",
                        render: (s) => (
                          <div className="flex items-center gap-2.5">
                            <div className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-[#e5e5e5] bg-[#fafafa] text-[#286cf0]">
                              <ServiceCategoryIcon icon={s.icon} category={s.category} className="size-4" />
                            </div>
                            <div>
                              <p className="font-semibold text-[#171717] text-xs">{s.name}</p>
                              <p className="text-[11px] text-[#717680]">
                                {s.category} · {s.sourceType || "Master Catalog"} ·{" "}
                                <span className="font-mono">{s.unit}</span>
                              </p>
                            </div>
                          </div>
                        ),
                      },
                      {
                        key: "units",
                        label: "Units / Buyers",
                        render: (s) => (
                          <div className="text-xs tabular-nums">
                            <p className="font-semibold text-[#171717]">
                              {Number(s.unitsSold || 0).toLocaleString("en-IN")} {s.unit}
                            </p>
                            <p className="text-[11px] text-[#717680]">
                              {s.uniqueCustomersCount || 0} buyers ({s.repeatCustomersCount || 0} repeat)
                            </p>
                          </div>
                        ),
                      },
                      {
                        key: "top_area_partner",
                        label: "Top PIN & Store",
                        render: (s) => (
                          <div className="text-xs max-w-[175px]">
                            <p className="font-medium text-[#171717] truncate">{s.topAreaPin || "—"}</p>
                            <p className="text-[11px] text-[#717680] truncate">{s.topPartnerName || "—"}</p>
                          </div>
                        ),
                      },
                      {
                        key: "top_rider",
                        label: "Top Rider",
                        render: (s) => (
                          <div className="text-xs max-w-[140px]">
                            <p className="font-medium text-[#171717] truncate">{s.topRiderName || "—"}</p>
                            <p className="text-[11px] text-[#717680]">{s.topRiderOrders || 0} orders</p>
                          </div>
                        ),
                      },
                      {
                        key: "price",
                        label: "Store Rates",
                        render: (s) => (
                          <div className="text-xs tabular-nums" onClick={(e) => e.stopPropagation()}>
                            <p className="font-semibold text-[#171717]">
                              {s.priceSpread && s.priceSpread.min > 0
                                ? s.priceSpread.min === s.priceSpread.max
                                  ? `₹${s.priceSpread.min}`
                                  : `₹${s.priceSpread.min}–₹${s.priceSpread.max}`
                                : "Partner-Set"}
                            </p>
                            <button
                              type="button"
                              onClick={() => setAdoptingService(s)}
                              className="text-[11px] text-[#286cf0] hover:underline flex items-center gap-1 cursor-pointer"
                            >
                              <Store className="size-3" />
                              {s.partnerStoresCount}/{s.totalPartnerStores || 0} Stores
                            </button>
                          </div>
                        ),
                      },
                      {
                        key: "revenue",
                        label: "Orders / GMV",
                        render: (s) => (
                          <div className="text-xs tabular-nums">
                            <p className="font-semibold text-[#00a85b]">{formatServiceInr(s.financials.grossRevenue)}</p>
                            <p className="text-[11px] text-[#717680]">{s.financials.totalOrders} orders</p>
                          </div>
                        ),
                      },
                      {
                        key: "status",
                        label: "Status",
                        render: (s) => (
                          <div onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              onClick={() =>
                                statusToggleMutation.mutate({
                                  id: s.id,
                                  nextStatus: s.status === "Active" ? "Inactive" : "Active",
                                })
                              }
                            >
                              <StatusPill value={s.status} />
                            </button>
                          </div>
                        ),
                      },
                      {
                        key: "actions",
                        label: "Controls",
                        render: (s) => (
                          <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                void navigate({
                                  to: "/services/$serviceId",
                                  params: { serviceId: s.id },
                                })
                              }
                              className="h-7 rounded-md border-[#d5d7da] bg-white text-[11px] font-medium text-[#171717]"
                            >
                              360°
                            </Button>
                            {s.canPromoteToMaster ? (
                              <Button
                                size="sm"
                                onClick={() => promoteMutation.mutate(s)}
                                disabled={promoteMutation.isPending}
                                title="Promote recorded service to Master Catalog"
                                className="h-7 rounded-md bg-[#286cf0] text-[11px] font-medium text-white hover:bg-[#1e5cd6]"
                              >
                                <UploadCloud className="size-3" />
                              </Button>
                            ) : (
                              <>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => setEditingMasterService(s)}
                                  className="h-7 rounded-md border-[#d5d7da] bg-white text-[11px]"
                                >
                                  <Pencil className="size-3" />
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => {
                                    setSyncingServiceId(s.id);
                                    syncToPartnersMutation.mutate({ serviceId: s.id, overridePrice: false });
                                  }}
                                  disabled={syncToPartnersMutation.isPending && syncingServiceId === s.id}
                                  title="Sync to partner stores"
                                  className="h-7 rounded-md border-[#d5d7da] bg-white text-[11px] text-[#286cf0]"
                                >
                                  <Zap className="size-3" />
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => setDeletingMasterService(s)}
                                  title="Delete Everywhere"
                                  className="h-7 rounded-md border-[#eb4137]/30 bg-white text-[11px] text-[#eb4137]"
                                >
                                  <Trash2 className="size-3" />
                                </Button>
                              </>
                            )}
                          </div>
                        ),
                      },
                    ]}
                  />
                )}
              </div>
            )}

            {/* TAB 2: CATEGORIES */}
            {activeTab === "categories" && (
              <CategoryManagementGrid
                categories={categoryIntelligence}
                onEditCategory={(cat) => setEditingCategory(cat)}
                onDeleteCategory={(cat) => {
                  if (cat.totalServices > 0) {
                    toast.error(`Move or delete the ${cat.totalServices} service(s) inside "${cat.name}" first.`);
                    return;
                  }
                  deleteCatMutation.mutate(cat.id);
                }}
                onFilterServices={(catName) => {
                  setFilters((prev) => ({ ...prev, category: catName }));
                  setActiveTab("services");
                }}
              />
            )}

            {/* TAB 3: PARTNER STORE RATE CARDS */}
            {activeTab === "partner_rates" && (
              <div className="space-y-4">
                <div className="flex flex-wrap gap-3">
                  <div className="relative flex-1 min-w-[240px]">
                    <Search className="absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-[#717680]" />
                    <input
                      value={partnerRateSearch}
                      onChange={(e) => setPartnerRateSearch(e.target.value)}
                      placeholder="Search store name, city or service..."
                      className="h-9 w-full rounded-lg border border-[#d5d7da] bg-white pl-9 pr-3 text-xs text-[#171717] focus:border-[#286cf0] focus:outline-none"
                    />
                  </div>
                  <Select value={partnerCityFilter} onValueChange={setPartnerCityFilter}>
                    <SelectTrigger className="h-9 w-44 rounded-lg bg-white border-[#d5d7da] text-xs text-[#171717]">
                      <SelectValue placeholder="All Cities" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Cities</SelectItem>
                      {uniqueCities.map((c) => (
                        <SelectItem key={c} value={c}>
                          {c}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <DataTable
                  loading={partnerServicesQuery.isLoading}
                  rows={filteredPartnerRates}
                  emptyMessage="No partner store rate cards match the filter."
                  columns={[
                    {
                      key: "partner",
                      label: "Partner Store",
                      render: (r) => (
                        <div>
                          <p className="font-semibold text-[#171717] text-xs">{r.partnerName}</p>
                          <p className="text-[11px] text-[#717680]">{r.city}</p>
                        </div>
                      ),
                    },
                    {
                      key: "service",
                      label: "Service & SLA",
                      render: (r) => (
                        <div>
                          <p className="font-semibold text-[#171717] text-xs">{r.name}</p>
                          <p className="text-[11px] text-[#717680]">{r.turnaroundHours}h SLA · {r.category}</p>
                        </div>
                      ),
                    },
                    {
                      key: "price",
                      label: "Store Rate",
                      render: (r) => (
                        <span className="font-semibold text-[#171717] text-xs tabular-nums">
                          ₹{r.price} /{r.unit}
                        </span>
                      ),
                    },
                    { key: "status", label: "Status", render: (r) => <StatusPill value={r.status} /> },
                    {
                      key: "actions",
                      label: "Controls",
                      render: (r) => (
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setEditingPartnerService(r)}
                            className="h-7 rounded-md border-[#d5d7da] bg-white text-[11px] font-medium"
                          >
                            <Pencil className="size-3 mr-1" /> Edit
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              partnerStatusMutation.mutate({
                                serviceId: r.id,
                                action: r.enabled ? "disable" : "activate",
                              })
                            }
                            className="h-7 rounded-md border-[#d5d7da] bg-white text-[11px] font-medium"
                          >
                            {r.enabled ? (
                              <>
                                <PauseCircle className="size-3 mr-1 text-amber-600" /> Pause
                              </>
                            ) : (
                              <>
                                <PlayCircle className="size-3 mr-1 text-[#00a85b]" /> Enable
                              </>
                            )}
                          </Button>
                        </div>
                      ),
                    },
                  ]}
                />
              </div>
            )}

            {/* TAB 4: PENDING APPROVALS */}
            {activeTab === "service_approvals" && (
              <div className="space-y-4">
                <div className="relative max-w-md">
                  <Search className="absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-[#717680]" />
                  <input
                    value={approvalSearch}
                    onChange={(e) => setApprovalSearch(e.target.value)}
                    placeholder="Search partner business or service name..."
                    className="h-9 w-full rounded-lg border border-[#d5d7da] bg-white pl-9 pr-3 text-xs text-[#171717] focus:border-[#286cf0] focus:outline-none"
                  />
                </div>

                <DataTable
                  loading={approvalsQuery.isLoading}
                  rows={filteredServiceApprovals}
                  emptyMessage="All partner service requests have been reviewed."
                  columns={[
                    {
                      key: "store",
                      label: "Partner Store",
                      render: (r) => (
                        <div>
                          <p className="font-semibold text-[#171717] text-xs">{r.businessName}</p>
                          <p className="text-[10px] font-mono text-[#717680]">{r.partnerId}</p>
                        </div>
                      ),
                    },
                    {
                      key: "service",
                      label: "Requested Service & Rate",
                      render: (r) => (
                        <div>
                          <p className="font-semibold text-[#171717] text-xs">{r.requestedChanges?.["name"] || "Service"}</p>
                          <p className="text-[11px] text-[#717680]">
                            ₹{r.requestedChanges?.["price"] ?? 0} /{r.requestedChanges?.["unit"] || "pc"} ·{" "}
                            {r.requestedChanges?.["turnaroundHours"] ?? 24}h
                          </p>
                        </div>
                      ),
                    },
                    {
                      key: "reason",
                      label: "Notes",
                      render: (r) => <span className="text-xs text-[#717680]">{r.reason || "—"}</span>,
                    },
                    {
                      key: "actions",
                      label: "Review",
                      render: (r) => (
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            size="sm"
                            disabled={approveApprovalMutation.isPending}
                            onClick={() => approveApprovalMutation.mutate(r.requestId)}
                            className="h-8 rounded-lg bg-[#00a85b] hover:bg-[#008f4d] text-white text-xs font-medium"
                          >
                            <CheckCircle2 className="size-3.5 mr-1" /> Approve
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setRejectingRequest(r);
                              setRejectReasonInput("");
                            }}
                            className="h-8 rounded-lg border-[#eb4137]/30 bg-white text-[#eb4137] hover:bg-[#eb4137]/5 text-xs font-medium"
                          >
                            <XCircle className="size-3.5 mr-1" /> Reject
                          </Button>
                        </div>
                      ),
                    },
                  ]}
                />
              </div>
            )}

            {/* TAB 5: CUSTOMER REACH & RIDER MATRIX */}
            {activeTab === "leaderboards" && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div className="rounded-lg border border-[#e5e5e5] overflow-hidden">
                  <div className="px-4 py-3 bg-[#fafafa] border-b border-[#e5e5e5] flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#171717] inline-flex items-center gap-1.5">
                      <Users className="size-3.5 text-[#286cf0]" />
                      Top Service Buyers ({cmd?.leaderboards.topCustomers.length || 0})
                    </span>
                    <button
                      type="button"
                      onClick={() => openKpiPage("unique_customers")}
                      className="text-xs font-medium text-[#286cf0] hover:underline cursor-pointer"
                    >
                      Open KPI →
                    </button>
                  </div>
                  <table className="table-default">
                    <thead>
                      <tr>
                        <th>Customer</th>
                        <th>Top Service</th>
                        <th>Orders / Units</th>
                        <th>Total Spend</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(cmd?.leaderboards.topCustomers || []).slice(0, 12).map((c) => (
                        <tr
                          key={c.customerId}
                          onClick={() =>
                            void navigate({
                              to: "/crm/$entityType/$entityId" as any,
                              params: { entityType: "customer", entityId: c.customerId } as any,
                            })
                          }
                          className="cursor-pointer"
                        >
                          <td>
                            <p className="font-semibold text-[#171717]">{c.name}</p>
                            <p className="text-[11px] text-[#717680]">{c.city} · {c.pincode}</p>
                          </td>
                          <td className="text-xs">{c.topServiceName}</td>
                          <td className="tabular-nums">{c.ordersCount} ({c.unitsBought} units)</td>
                          <td className="tabular-nums font-semibold text-[#171717]">{formatServiceInr(c.gmv)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="rounded-lg border border-[#e5e5e5] overflow-hidden">
                  <div className="px-4 py-3 bg-[#fafafa] border-b border-[#e5e5e5] flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#171717] inline-flex items-center gap-1.5">
                      <Bike className="size-3.5 text-[#286cf0]" />
                      Top Riders Across Services ({cmd?.leaderboards.topRiders.length || 0})
                    </span>
                    <button
                      type="button"
                      onClick={() => openKpiPage("top_rider")}
                      className="text-xs font-medium text-[#286cf0] hover:underline cursor-pointer"
                    >
                      Open KPI →
                    </button>
                  </div>
                  <table className="table-default">
                    <thead>
                      <tr>
                        <th>Rider / Fleet</th>
                        <th>Top Service</th>
                        <th>Orders / Legs</th>
                        <th>Call</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(cmd?.leaderboards.topRiders || []).slice(0, 12).map((r, i) => (
                        <tr key={`${r.riderId}-${i}`}>
                          <td>
                            <p className="font-semibold text-[#171717]">{r.name}</p>
                            <p className="text-[11px] text-[#717680]">{r.fleetType} · {r.unitsCarried} units</p>
                          </td>
                          <td className="text-xs">{r.topServiceName}</td>
                          <td className="tabular-nums font-semibold">{r.ordersHandled} ({r.pickupLegs}P/{r.deliveryLegs}D)</td>
                          <td>
                            {r.phone ? (
                              <a href={`tel:${r.phone}`} className="text-[#286cf0]">
                                <Phone className="size-3.5" />
                              </a>
                            ) : (
                              "—"
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </PanelCard>
      </div>

      {/* QUICK 360 DRAWER */}
      <Sheet open={Boolean(drawerService)} onOpenChange={(open) => !open && setDrawerService(null)}>
        <SheetContent side="right" className="w-full sm:max-w-3xl overflow-y-auto bg-[#fafafa] text-[#171717] border-[#e5e5e5] p-5">
          <SheetHeader className="sr-only">
            <SheetTitle>{drawerService?.name || "Service 360"}</SheetTitle>
            <SheetDescription>Service analytics and controls</SheetDescription>
          </SheetHeader>
          {drawerService && (
            <Service360Workspace
              service={drawerService}
              onOpenFullPage={() => {
                const sid = drawerService.id;
                setDrawerService(null);
                void navigate({ to: "/services/$serviceId", params: { serviceId: sid } });
              }}
              onSync={(override) => syncToPartnersMutation.mutate({ serviceId: drawerService.id, overridePrice: override })}
              onRequestDelete={() => setDeletingMasterService(drawerService)}
            />
          )}
        </SheetContent>
      </Sheet>

      {/* DIALOGS */}
      {editingMasterService && (
        <EditServiceDialog
          service={editingMasterService}
          categories={allCategories}
          onClose={() => setEditingMasterService(null)}
        />
      )}

      <DeleteCascadeConfirmDialog
        service={deletingMasterService}
        onClose={() => setDeletingMasterService(null)}
        onDeleted={() => setDrawerService(null)}
      />

      {editingCategory && (
        <CreateOrEditCategoryDialog
          editingCategory={editingCategory}
          onCloseEdit={() => setEditingCategory(null)}
        />
      )}

      <PartnerAdoptionModal
        service={adoptingService}
        allPartners={allPartners}
        onClose={() => setAdoptingService(null)}
        onSync={(override) => {
          if (adoptingService) {
            syncToPartnersMutation.mutate({ serviceId: adoptingService.id, overridePrice: override });
            setAdoptingService(null);
          }
        }}
      />

      {editingPartnerService && (
        <EditPartnerRateDialog
          item={editingPartnerService}
          onClose={() => setEditingPartnerService(null)}
          isSaving={partnerRateEditMutation.isPending}
          onSave={(price, turnaroundHours) =>
            partnerRateEditMutation.mutate({
              serviceId: editingPartnerService.id,
              payload: { price, turnaroundHours },
            })
          }
        />
      )}

      <Dialog open={Boolean(rejectingRequest)} onOpenChange={(open) => !open && setRejectingRequest(null)}>
        <DialogContent className="max-w-md bg-white text-[#171717] border-[#e5e5e5]">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold text-[#eb4137] flex items-center gap-1.5">
              <XCircle className="size-4" /> Reject Service Request
            </DialogTitle>
            <DialogDescription className="text-xs text-[#717680]">
              Explain why this store service submission cannot be approved.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div>
              <Label className="text-xs font-medium text-[#171717]">Rejection Feedback</Label>
              <Input
                value={rejectReasonInput}
                onChange={(e) => setRejectReasonInput(e.target.value)}
                placeholder="Reason for rejection..."
                className="mt-1 h-9 text-xs bg-white text-[#171717]"
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setRejectingRequest(null)}
              className="rounded-lg border-[#d5d7da] bg-white text-xs font-medium"
            >
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={!rejectReasonInput.trim() || rejectApprovalMutation.isPending}
              onClick={() =>
                rejectingRequest &&
                rejectApprovalMutation.mutate({
                  requestId: rejectingRequest.requestId,
                  reason: rejectReasonInput.trim(),
                })
              }
              className="rounded-lg bg-[#eb4137] text-white hover:bg-[#d33329] text-xs font-medium"
            >
              Reject Request
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AdminShell>
  );
}

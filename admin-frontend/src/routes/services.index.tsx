import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Award,
  BarChart3,
  Bike,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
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
import { DataTable, KpiCard, SectionCard, StatusPill } from "../components/AdminUI";
import {
  approvePartnerRequest,
  bulkServiceAction,
  deleteCategory,
  fetchCategoryIntelligence,
  fetchPartnerApprovalRequests,
  fetchPartnerServices,
  fetchServiceCategories,
  fetchServicesIntelligence,
  fetchServiceStats,
  rejectPartnerRequest,
  syncMasterServiceToPartners,
  togglePartnerServiceStatus,
  toggleServiceStatus,
  updatePartnerServiceRate,
  type CategoryIntelligence,
  type PartnerApprovalRequest,
  type PartnerServiceRow,
  type ServiceIntelligence,
  type ServiceRider,
} from "../api/services";
import { fetchPartners } from "../api/partners";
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
      "Master catalog, 9-category live tracker, Service 360 detail pages, and bidirectional partner/customer cascade sync."
    ),
  component: ServicesPage,
});

export function ServicesPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const intelQuery = useQuery({ queryKey: ["admin", "services", "intelligence"], queryFn: fetchServicesIntelligence });
  const statsQuery = useQuery({ queryKey: ["admin", "services", "stats"], queryFn: fetchServiceStats });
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

  const [activeTab, setActiveTab] = useState<
    "services" | "categories" | "partner_rates" | "service_approvals" | "riders_matrix"
  >("services");
  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [unitFilter, setUnitFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [adoptionFilter, setAdoptionFilter] = useState("all");
  const [sortBy, setSortBy] = useState<"revenue" | "orders" | "price_desc" | "price_asc" | "name" | "adoption">(
    "revenue"
  );
  const [viewMode, setViewMode] = useState<"table" | "grid">("table");
  const [showAreaStats, setShowAreaStats] = useState(false);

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

  const allIntelligence = intelQuery.data ?? [];
  const stats = statsQuery.data;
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
    queryClient.invalidateQueries({ queryKey: ["admin", "services"] });
    queryClient.invalidateQueries({ queryKey: ["admin", "service-categories"] });
    queryClient.invalidateQueries({ queryKey: ["admin", "partner-services"] });
    queryClient.invalidateQueries({ queryKey: ["admin", "partner-approvals"] });
  };

  const statusToggleMutation = useMutation({
    mutationFn: ({ id, nextStatus }: { id: string; nextStatus: "Active" | "Inactive" }) =>
      toggleServiceStatus(id, nextStatus),
    onSuccess: (_, vars) => {
      toast.success(`Service marked ${vars.nextStatus}`);
      invalidateAll();
    },
    onError: () => toast.error("Failed to update status."),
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

  const metrics = useMemo(() => {
    const totalRev = allIntelligence.reduce((s, x) => s + x.financials.grossRevenue, 0);
    const totalOrds = allIntelligence.reduce((s, x) => s + x.financials.totalOrders, 0);
    const activeCount = allIntelligence.filter((s) => s.status === "Active").length;
    const totalAdopt = allIntelligence.reduce((s, x) => s + (x.partnerAdoptionRate ?? 0), 0);
    const avgAdoption = allIntelligence.length > 0 ? Math.round(totalAdopt / allIntelligence.length) : 0;
    const topCategoryRow = categoryIntelligence.length
      ? [...categoryIntelligence].sort((a, b) => b.grossRevenue - a.grossRevenue)[0]
      : null;

    return {
      totalServices: stats?.totalServices ?? allIntelligence.length,
      activeServices: stats?.activeServices ?? activeCount,
      inactiveServices: stats?.inactiveServices ?? Math.max(0, allIntelligence.length - activeCount),
      totalCategories: stats?.totalCategories ?? categoryIntelligence.length,
      totalRevenue: stats?.totalServiceRevenue ?? totalRev,
      totalOrders: stats?.totalOrdersDelivered ?? totalOrds,
      topCategory: stats?.topCategory || topCategoryRow?.name || "—",
      topCategoryRevenue: stats?.topCategoryRevenue ?? topCategoryRow?.grossRevenue ?? 0,
      averageAdoption: Math.round(stats?.averageAdoptionRate ?? avgAdoption),
      activeStores: stats?.activePartnerStores ?? allPartners.length,
      areaWiseStats: stats?.areaWiseStats ?? [],
    };
  }, [allIntelligence, stats, categoryIntelligence, allPartners.length]);

  const filteredServices = useMemo(() => {
    return allIntelligence
      .filter((s) => {
        if (searchQuery) {
          const q = searchQuery.toLowerCase();
          if (
            !s.name.toLowerCase().includes(q) &&
            !s.category.toLowerCase().includes(q) &&
            !s.id.toLowerCase().includes(q) &&
            !s.unit.toLowerCase().includes(q)
          )
            return false;
        }
        if (
          categoryFilter !== "all" &&
          s.category.toLowerCase() !== categoryFilter.toLowerCase() &&
          s.categoryId.toLowerCase() !== categoryFilter.toLowerCase()
        )
          return false;
        if (unitFilter !== "all" && !s.unit.toLowerCase().includes(unitFilter.toLowerCase())) return false;
        if (statusFilter !== "all" && s.status.toLowerCase() !== statusFilter.toLowerCase()) return false;
        if (adoptionFilter !== "all") {
          const rate = s.partnerAdoptionRate ?? 0;
          if (adoptionFilter === "high" && rate < 70) return false;
          if (adoptionFilter === "mid" && (rate < 30 || rate >= 70)) return false;
          if (adoptionFilter === "low" && rate >= 30) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === "revenue") return b.financials.grossRevenue - a.financials.grossRevenue;
        if (sortBy === "orders") return b.financials.totalOrders - a.financials.totalOrders;
        if (sortBy === "price_desc") return (b.priceSpread?.max ?? b.basePrice ?? 0) - (a.priceSpread?.max ?? a.basePrice ?? 0);
        if (sortBy === "price_asc") return (a.priceSpread?.min ?? a.basePrice ?? 0) - (b.priceSpread?.min ?? b.basePrice ?? 0);
        if (sortBy === "adoption") return (b.partnerAdoptionRate ?? 0) - (a.partnerAdoptionRate ?? 0);
        return a.name.localeCompare(b.name);
      });
  }, [allIntelligence, searchQuery, categoryFilter, unitFilter, statusFilter, adoptionFilter, sortBy]);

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

  const handleExportCSV = () => {
    const headers = [
      "Service ID",
      "Service Name",
      "Category",
      "Unit",
      "Store Rate Spread (INR)",
      "Partner Adoption %",
      "Total Orders",
      "Gross Revenue (INR)",
      "Status",
    ];
    const csvRows = [
      headers.join(","),
      ...filteredServices.map((s) =>
        [
          s.id,
          `"${s.name.replace(/"/g, '""')}"`,
          `"${s.category}"`,
          s.unit,
          s.priceSpread && s.priceSpread.min > 0 ? `"₹${s.priceSpread.min}-${s.priceSpread.max}"` : `"Partner-Set"`,
          `${s.partnerAdoptionRate ?? 0}%`,
          s.financials.totalOrders,
          s.financials.grossRevenue.toFixed(2),
          s.status,
        ].join(",")
      ),
    ];
    const blob = new Blob([csvRows.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `QuickPress_Services_Catalog_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Services CSV exported!");
  };

  return (
    <AdminShell
      title="Services & Category Intelligence"
      subtitle="Single-source master service catalog, category analytics, partner store rate cards, and global cascade sync."
      actions={
        <div className="flex items-center gap-2 flex-wrap">
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              intelQuery.refetch();
              statsQuery.refetch();
              catIntelQuery.refetch();
              categoriesQuery.refetch();
              partnerServicesQuery.refetch();
              toast.success("Catalog metrics refreshed!");
            }}
            disabled={intelQuery.isRefetching}
            className="h-8 rounded-xl border-zinc-200 bg-white text-xs font-bold text-zinc-900 hover:bg-zinc-50"
          >
            <RefreshCw className={`size-3.5 mr-1.5 ${intelQuery.isRefetching ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </Button>

          <Button
            size="sm"
            variant="outline"
            onClick={handleExportCSV}
            className="h-8 rounded-xl border-zinc-200 bg-white px-3 text-xs font-bold text-zinc-900 hover:bg-zinc-50"
          >
            <Download className="size-3.5 mr-1.5" />
            <span>Export CSV</span>
          </Button>

          <CreateOrEditCategoryDialog />
          <CreateServiceDialog categories={allCategories} />
        </div>
      }
    >
      <div className="space-y-6">
        {/* 1. REAL KPI STRIP */}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <KpiCard
            kpi={{
              id: "tot-srv",
              label: "Master Services",
              value: metrics.totalServices.toLocaleString("en-IN"),
              hint: `${metrics.activeServices} Active · ${metrics.inactiveServices} Paused (${metrics.totalCategories} Cats)`,
              positive: true,
            }}
          />
          <KpiCard
            kpi={{
              id: "tot-rev",
              label: "Category GMV",
              value: `₹${metrics.totalRevenue.toLocaleString("en-IN", { minimumFractionDigits: 2 })}`,
              hint: "Live order revenue ledger",
              positive: true,
            }}
          />
          <KpiCard
            kpi={{
              id: "tot-ord",
              label: "Service Orders",
              value: metrics.totalOrders.toLocaleString("en-IN"),
              hint: "Booked & delivered",
              positive: true,
            }}
          />
          <KpiCard
            kpi={{
              id: "top-cat",
              label: "Top Category",
              value: metrics.topCategory,
              hint: `₹${metrics.topCategoryRevenue.toLocaleString("en-IN")} Gross`,
              positive: true,
            }}
          />
          <KpiCard
            kpi={{
              id: "prt-cov",
              label: "Partner Adoption",
              value: `${metrics.averageAdoption}%`,
              hint: `Across ${metrics.activeStores} Registered Hubs`,
              positive: metrics.averageAdoption >= 40,
            }}
          />
          <KpiCard
            kpi={{
              id: "sync-health",
              label: "Store Rate Cards",
              value: allPartnerServices.length.toLocaleString("en-IN"),
              hint: "Live Admin ↔ Partner sync",
              positive: true,
            }}
          />
        </div>

        {/* 2. AREA-WISE REAL SALES & DEMAND */}
        <div className="rounded-2xl border border-zinc-200/90 bg-white p-4 shadow-[0_4px_20px_rgba(0,0,0,0.03)]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex size-9 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-700">
                <MapPin className="size-4" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-xs font-black text-zinc-900 uppercase tracking-wider">
                    Area-Wise Sales &amp; Service Records ({metrics.areaWiseStats.length} Cities)
                  </h3>
                  <span className="rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 px-2 py-0.5 text-[10px] font-black">
                    Live Ledger
                  </span>
                </div>
                <p className="text-[11px] text-zinc-500 font-medium mt-0.5">
                  Actual geographic breakdown of booked orders and top category demand per city.
                </p>
              </div>
            </div>

            <Button
              size="sm"
              variant="outline"
              onClick={() => setShowAreaStats((v) => !v)}
              className="h-8 rounded-xl border-zinc-200 bg-white text-xs font-bold text-zinc-900 hover:bg-zinc-50 flex items-center gap-1.5"
            >
              <BarChart3 className="size-3.5 text-zinc-600" />
              <span>{showAreaStats ? "Hide Territory Analytics" : "Show Territory Analytics"}</span>
              {showAreaStats ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
            </Button>
          </div>

          {showAreaStats && (
            <div className="mt-4 pt-4 border-t border-zinc-100">
              {metrics.areaWiseStats.length > 0 ? (
                <div className="overflow-x-auto rounded-xl border border-zinc-200/90 bg-white">
                  <table className="w-full text-left text-xs tabular-nums">
                    <thead className="bg-zinc-50 border-b border-zinc-200/90 text-zinc-600 text-[10px] font-bold uppercase tracking-wider">
                      <tr>
                        <th className="px-4 py-3">City / Territory</th>
                        <th className="px-4 py-3">Total Orders</th>
                        <th className="px-4 py-3">Gross Revenue</th>
                        <th className="px-4 py-3">Top Demanded Service</th>
                        <th className="px-4 py-3">Top Service Revenue</th>
                        <th className="px-4 py-3">Registered Hubs</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100 text-zinc-900 font-medium">
                      {metrics.areaWiseStats.map((area) => (
                        <tr key={area.city} className="hover:bg-zinc-50/80">
                          <td className="px-4 py-3 font-black">{area.city}</td>
                          <td className="px-4 py-3 font-bold">{area.totalOrders.toLocaleString("en-IN")}</td>
                          <td className="px-4 py-3 font-black text-emerald-700">
                            ₹{area.grossRevenue.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                          </td>
                          <td className="px-4 py-3">
                            <span className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-xs font-bold text-zinc-900">
                              <Award className="size-3 text-amber-600" />
                              <span>{area.topService}</span>
                            </span>
                          </td>
                          <td className="px-4 py-3 font-bold">₹{area.topServiceRevenue.toLocaleString("en-IN")}</td>
                          <td className="px-4 py-3">{area.partnerCount} Store(s)</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="py-6 text-center text-xs font-medium text-zinc-500">
                  No city-wise order data recorded in live database yet.
                </div>
              )}
            </div>
          )}
        </div>

        {/* 4. CATEGORY-WISE LIVE TRACKER */}
        <CategoryTrackerStrip
          categories={categoryIntelligence}
          selectedCategoryId={categoryFilter}
          onSelectCategory={(cat) => {
            setCategoryFilter(cat);
            setActiveTab("services");
          }}
          onOpenManageTab={() => setActiveTab("categories")}
        />

        {/* 5. MAIN TABS & TABLES */}
        <SectionCard>
          <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-zinc-100">
            <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as typeof activeTab)}>
              <TabsList className="bg-zinc-100 p-1 rounded-xl flex-wrap h-auto">
                <TabsTrigger
                  value="services"
                  className="text-xs font-bold rounded-lg data-[state=active]:bg-white data-[state=active]:text-zinc-900 flex items-center gap-1.5"
                >
                  <BarChart3 className="size-3.5" />
                  <span>Master Services ({allIntelligence.length})</span>
                </TabsTrigger>
                <TabsTrigger
                  value="categories"
                  className="text-xs font-bold rounded-lg data-[state=active]:bg-white data-[state=active]:text-zinc-900 flex items-center gap-1.5"
                >
                  <Tag className="size-3.5" />
                  <span>Categories ({categoryIntelligence.length || allCategories.length})</span>
                </TabsTrigger>
                <TabsTrigger
                  value="partner_rates"
                  className="text-xs font-bold rounded-lg data-[state=active]:bg-white data-[state=active]:text-zinc-900 flex items-center gap-1.5"
                >
                  <Building2 className="size-3.5" />
                  <span>Partner Rate Cards ({allPartnerServices.length})</span>
                </TabsTrigger>
                <TabsTrigger
                  value="service_approvals"
                  className="text-xs font-bold rounded-lg data-[state=active]:bg-white data-[state=active]:text-zinc-900 flex items-center gap-1.5"
                >
                  <Clock className="size-3.5" />
                  <span>Pending Approvals</span>
                  {serviceApprovals.length > 0 && (
                    <span className="rounded-full bg-amber-500 text-white px-1.5 py-0.5 text-[10px] font-black leading-none">
                      {serviceApprovals.length}
                    </span>
                  )}
                </TabsTrigger>
                <TabsTrigger
                  value="riders_matrix"
                  className="text-xs font-bold rounded-lg data-[state=active]:bg-white data-[state=active]:text-zinc-900 flex items-center gap-1.5"
                >
                  <Bike className="size-3.5" />
                  <span>Rider Matrix</span>
                </TabsTrigger>
              </TabsList>
            </Tabs>

            <div className="flex items-center gap-2 text-xs font-bold text-zinc-600">
              <Layers className="size-4 text-emerald-700" />
              <span>
                {activeTab === "services"
                  ? `Showing ${filteredServices.length} Services`
                  : activeTab === "partner_rates"
                  ? `Showing ${filteredPartnerRates.length} Store Rates`
                  : activeTab === "service_approvals"
                  ? `${filteredServiceApprovals.length} Pending`
                  : `${categoryIntelligence.length} Categories`}
              </span>
            </div>
          </div>

          {/* TAB: MASTER SERVICES */}
          {activeTab === "services" && (
            <div className="mt-4 space-y-3">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
                <div className="relative lg:col-span-2">
                  <Search className="absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-zinc-400" />
                  <input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search service name, ID, category or unit..."
                    className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 pl-9 pr-3 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-emerald-600 focus:bg-white focus:outline-none"
                  />
                </div>

                <Select value={categoryFilter} onValueChange={setCategoryFilter}>
                  <SelectTrigger className="h-10 rounded-xl bg-zinc-50 border-zinc-200 text-xs text-zinc-900">
                    <SelectValue placeholder="All Categories" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Categories ({allCategories.length})</SelectItem>
                    {allCategories.map((c) => (
                      <SelectItem key={c.id} value={c.name}>
                        {c.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <Select value={unitFilter} onValueChange={setUnitFilter}>
                  <SelectTrigger className="h-10 rounded-xl bg-zinc-50 border-zinc-200 text-xs text-zinc-900">
                    <SelectValue placeholder="All Units" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Units</SelectItem>
                    <SelectItem value="kg">per kg</SelectItem>
                    <SelectItem value="pc">per piece</SelectItem>
                    <SelectItem value="pair">per pair</SelectItem>
                    <SelectItem value="set">per set</SelectItem>
                    <SelectItem value="panel">per panel</SelectItem>
                    <SelectItem value="bag">per bag</SelectItem>
                    <SelectItem value="sqft">per sq.ft</SelectItem>
                  </SelectContent>
                </Select>

                <Select value={statusFilter} onValueChange={setStatusFilter}>
                  <SelectTrigger className="h-10 rounded-xl bg-zinc-50 border-zinc-200 text-xs text-zinc-900">
                    <SelectValue placeholder="All Status" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Status</SelectItem>
                    <SelectItem value="active">Active</SelectItem>
                    <SelectItem value="inactive">Inactive</SelectItem>
                  </SelectContent>
                </Select>

                <Select value={adoptionFilter} onValueChange={setAdoptionFilter}>
                  <SelectTrigger className="h-10 rounded-xl bg-zinc-50 border-zinc-200 text-xs text-zinc-900">
                    <SelectValue placeholder="All Adoption" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Store Coverage</SelectItem>
                    <SelectItem value="high">High (&ge; 70%)</SelectItem>
                    <SelectItem value="mid">Medium (30% - 69%)</SelectItem>
                    <SelectItem value="low">Low (&lt; 30%)</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <Select value={sortBy} onValueChange={(v) => setSortBy(v as typeof sortBy)}>
                    <SelectTrigger className="h-8 w-44 rounded-lg border-zinc-200 bg-white text-xs text-zinc-900 font-bold">
                      <SelectValue placeholder="Sort order" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="revenue">Sort: Revenue High → Low</SelectItem>
                      <SelectItem value="orders">Sort: Orders High → Low</SelectItem>
                      <SelectItem value="adoption">Sort: Store Coverage %</SelectItem>
                      <SelectItem value="price_desc">Sort: Store Rate High → Low</SelectItem>
                      <SelectItem value="price_asc">Sort: Store Rate Low → High</SelectItem>
                      <SelectItem value="name">Sort: Name (A - Z)</SelectItem>
                    </SelectContent>
                  </Select>

                  {selectedIds.length > 0 && (
                    <div className="flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50/70 px-2.5 py-1">
                      <span className="text-[11px] font-black text-zinc-900">{selectedIds.length} Selected:</span>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={bulkMutation.isPending}
                        onClick={() => bulkMutation.mutate({ action: "activate" })}
                        className="h-7 rounded-lg border-zinc-200 bg-white text-[11px] font-bold text-zinc-900"
                      >
                        Activate
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={bulkMutation.isPending}
                        onClick={() => bulkMutation.mutate({ action: "deactivate" })}
                        className="h-7 rounded-lg border-zinc-200 bg-white text-[11px] font-bold text-zinc-900"
                      >
                        Pause
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={bulkMutation.isPending}
                        onClick={() => bulkMutation.mutate({ action: "sync" })}
                        className="h-7 rounded-lg border-emerald-300 bg-white text-[11px] font-bold text-emerald-800"
                      >
                        Sync Stores
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={bulkMutation.isPending}
                        onClick={() => bulkMutation.mutate({ action: "delete" })}
                        className="h-7 rounded-lg border-rose-200 bg-rose-50 text-[11px] font-bold text-rose-800"
                      >
                        Delete Everywhere
                      </Button>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-1 rounded-xl border border-zinc-200 bg-zinc-50 p-1">
                  <button
                    type="button"
                    onClick={() => setViewMode("table")}
                    className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold ${
                      viewMode === "table" ? "bg-white text-zinc-900 shadow-2xs" : "text-zinc-500"
                    }`}
                  >
                    <List className="size-3.5" /> Table
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode("grid")}
                    className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold ${
                      viewMode === "grid" ? "bg-white text-zinc-900 shadow-2xs" : "text-zinc-500"
                    }`}
                  >
                    <LayoutGrid className="size-3.5" /> Cards
                  </button>
                </div>
              </div>

              {viewMode === "grid" ? (
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 pt-2 tabular-nums">
                  {filteredServices.map((s) => (
                    <div
                      key={s.id}
                      onClick={() => setDrawerService(s)}
                      className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-[0_4px_20px_rgba(0,0,0,0.03)] hover:border-emerald-300 cursor-pointer flex flex-col justify-between gap-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-700">
                            <ServiceCategoryIcon icon={s.icon} category={s.category} className="size-5" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs font-black text-zinc-900 truncate">{s.name}</p>
                            <p className="text-[11px] font-medium text-zinc-500">
                              {s.category} · {s.sla}
                            </p>
                          </div>
                        </div>
                        <StatusPill value={s.status} />
                      </div>

                      <div className="grid grid-cols-3 gap-2 rounded-xl border border-zinc-100 bg-zinc-50 p-2.5 text-center">
                        <div>
                          <p className="text-[10px] font-bold uppercase text-zinc-500">Store Rate</p>
                          <p className="text-xs font-black text-zinc-900">
                            {s.priceSpread && s.priceSpread.min > 0
                              ? s.priceSpread.min === s.priceSpread.max
                                ? `₹${s.priceSpread.min}/${s.unit}`
                                : `₹${s.priceSpread.min}–₹${s.priceSpread.max}`
                              : "Partner-Set"}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] font-bold uppercase text-zinc-500">Stores</p>
                          <p className="text-xs font-black text-zinc-900">
                            {s.partnerStoresCount}/{s.totalPartnerStores || 0}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] font-bold uppercase text-zinc-500">GMV</p>
                          <p className="text-xs font-black text-emerald-700">
                            ₹{s.financials.grossRevenue.toLocaleString("en-IN")}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-1.5 pt-1" onClick={(e) => e.stopPropagation()}>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => navigate({ to: "/services/$serviceId", params: { serviceId: s.id } })}
                          className="h-7 rounded-lg border-zinc-200 bg-white text-[11px] font-bold text-zinc-900"
                        >
                          <ExternalLink className="size-3 mr-1" /> 360° Page
                        </Button>
                        <div className="flex items-center gap-1">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setEditingMasterService(s)}
                            className="h-7 rounded-lg border-zinc-200 bg-white text-[11px] font-bold text-zinc-900"
                          >
                            <Pencil className="size-3" />
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setDeletingMasterService(s)}
                            className="h-7 rounded-lg border-rose-200 bg-rose-50 text-[11px] font-bold text-rose-800"
                          >
                            <Trash2 className="size-3" />
                          </Button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <DataTable
                  loading={intelQuery.isLoading}
                  rows={filteredServices}
                  onRowClick={(row) => setDrawerService(row)}
                  emptyMessage="No services match the active filter."
                  columns={[
                    {
                      key: "select",
                      label: "Pick",
                      render: (s) => (
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(s.id)}
                          onClick={(e) => e.stopPropagation()}
                          onChange={() => toggleSelected(s.id)}
                          aria-label={`Select ${s.name}`}
                        />
                      ),
                    },
                    {
                      key: "name",
                      label: "Service & Category",
                      render: (s) => (
                        <div className="flex items-center gap-3">
                          <div className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-700 font-black text-xs">
                            <ServiceCategoryIcon icon={s.icon} category={s.category} className="size-4" />
                          </div>
                          <div>
                            <p className="font-bold text-zinc-900 text-xs">{s.name}</p>
                            <p className="text-[11px] text-zinc-500 font-medium">
                              {s.category} · {s.sla} · <span className="font-mono">{s.id}</span>
                            </p>
                          </div>
                        </div>
                      ),
                    },
                    {
                      key: "price",
                      label: "Store Rate Spread",
                      render: (s) => (
                        <div className="text-xs tabular-nums">
                          {s.priceSpread && s.priceSpread.min > 0 ? (
                            <>
                              <p className="font-black text-zinc-900">
                                {s.priceSpread.min === s.priceSpread.max
                                  ? `₹${s.priceSpread.min}`
                                  : `₹${s.priceSpread.min}–₹${s.priceSpread.max}`}{" "}
                                <span className="text-zinc-500 font-semibold">/{s.unit}</span>
                              </p>
                              <p className="text-[10px] text-zinc-500">
                                Partner-submitted rate
                              </p>
                            </>
                          ) : (
                            <>
                              <p className="font-bold text-zinc-700">
                                Partner-Set <span className="text-zinc-400 font-semibold">/{s.unit}</span>
                              </p>
                              <p className="text-[10px] text-zinc-500">Awaiting store rates</p>
                            </>
                          )}
                        </div>
                      ),
                    },
                    {
                      key: "adoption",
                      label: "Store Adoption",
                      render: (s) => {
                        const count = s.partnerStoresCount || 0;
                        const total = s.totalPartnerStores || 0;
                        const pct = Math.min(100, Math.max(0, Math.round(s.partnerAdoptionRate ?? 0)));
                        return (
                          <div className="space-y-1 tabular-nums" onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              onClick={() => setAdoptingService(s)}
                              className="text-xs font-bold text-zinc-900 hover:text-emerald-700 hover:underline flex items-center gap-1"
                            >
                              <Store className="size-3 text-zinc-500" />
                              <span>
                                {count}/{total} Stores ({pct}%)
                              </span>
                            </button>
                            <div className="h-1.5 w-24 rounded-full bg-zinc-100 overflow-hidden">
                              <div className="h-full rounded-full bg-emerald-600" style={{ width: `${pct}%` }} />
                            </div>
                          </div>
                        );
                      },
                    },
                    {
                      key: "revenue",
                      label: "Orders / GMV",
                      render: (s) => (
                        <div className="text-xs tabular-nums">
                          <p className="font-black text-emerald-700">₹{s.financials.grossRevenue.toLocaleString("en-IN")}</p>
                          <p className="text-[10px] text-zinc-500 font-semibold">{s.financials.totalOrders} orders</p>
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
                            title="Toggle Active / Paused across platform"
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
                            onClick={() => navigate({ to: "/services/$serviceId", params: { serviceId: s.id } })}
                            className="h-7 rounded-lg border-zinc-200 bg-white text-[11px] font-bold text-zinc-900 hover:bg-zinc-50"
                          >
                            360° Page
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setEditingMasterService(s)}
                            className="h-7 rounded-lg border-zinc-200 bg-white text-[11px] font-bold text-zinc-900 hover:bg-zinc-50"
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
                            className="h-7 rounded-lg border-emerald-200 bg-emerald-50 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100"
                          >
                            <Zap className="size-3" />
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setDeletingMasterService(s)}
                            title="Delete Everywhere"
                            className="h-7 rounded-lg border-rose-200 bg-rose-50 text-[11px] font-bold text-rose-800 hover:bg-rose-100"
                          >
                            <Trash2 className="size-3" />
                          </Button>
                        </div>
                      ),
                    },
                  ]}
                />
              )}
            </div>
          )}

          {/* TAB: CATEGORIES MANAGEMENT */}
          {activeTab === "categories" && (
            <div className="mt-4">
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
                  setCategoryFilter(catName);
                  setActiveTab("services");
                }}
              />
            </div>
          )}

          {/* TAB: PARTNER STORE RATE CARDS */}
          {activeTab === "partner_rates" && (
            <div className="mt-4 space-y-4">
              <div className="flex flex-wrap gap-3">
                <div className="relative flex-1 min-w-[240px]">
                  <Search className="absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-zinc-400" />
                  <input
                    value={partnerRateSearch}
                    onChange={(e) => setPartnerRateSearch(e.target.value)}
                    placeholder="Search store name, city or service..."
                    className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 pl-9 pr-3 text-xs text-zinc-900 focus:border-emerald-600 focus:bg-white focus:outline-none"
                  />
                </div>
                <Select value={partnerCityFilter} onValueChange={setPartnerCityFilter}>
                  <SelectTrigger className="h-10 w-44 rounded-xl bg-zinc-50 border-zinc-200 text-xs text-zinc-900">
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
                        <p className="font-bold text-zinc-900 text-xs">{r.partnerName}</p>
                        <p className="text-[11px] text-zinc-500">{r.city}</p>
                      </div>
                    ),
                  },
                  {
                    key: "service",
                    label: "Service & Turnaround",
                    render: (r) => (
                      <div>
                        <p className="font-bold text-zinc-900 text-xs">{r.name}</p>
                        <p className="text-[11px] text-zinc-500">{r.turnaroundHours}h SLA · {r.category}</p>
                      </div>
                    ),
                  },
                  {
                    key: "price",
                    label: "Custom Store Rate",
                    render: (r) => (
                      <span className="font-black text-zinc-900 text-xs tabular-nums">
                        ₹{r.price} /{r.unit}
                      </span>
                    ),
                  },
                  {
                    key: "orders",
                    label: "Orders / Rev",
                    render: (r) => (
                      <div className="text-xs tabular-nums">
                        <p className="font-black text-emerald-700">₹{r.revenue.toLocaleString("en-IN")}</p>
                        <p className="text-[10px] text-zinc-500">{r.ordersCount} orders</p>
                      </div>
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
                          className="h-7 rounded-lg border-zinc-200 bg-white text-[11px] font-bold text-zinc-900"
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
                          className="h-7 rounded-lg border-zinc-200 bg-white text-[11px] font-bold text-zinc-900"
                        >
                          {r.enabled ? (
                            <>
                              <PauseCircle className="size-3 mr-1 text-amber-700" /> Pause
                            </>
                          ) : (
                            <>
                              <PlayCircle className="size-3 mr-1 text-emerald-700" /> Enable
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

          {/* TAB: PENDING SERVICE APPROVALS */}
          {activeTab === "service_approvals" && (
            <div className="mt-4 space-y-4">
              <div className="relative max-w-md">
                <Search className="absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-zinc-400" />
                <input
                  value={approvalSearch}
                  onChange={(e) => setApprovalSearch(e.target.value)}
                  placeholder="Search partner business or service name..."
                  className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 pl-9 pr-3 text-xs text-zinc-900 focus:border-emerald-600 focus:bg-white focus:outline-none"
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
                        <p className="font-bold text-zinc-900 text-xs">{r.businessName}</p>
                        <p className="text-[10px] font-mono text-zinc-500">{r.partnerId}</p>
                      </div>
                    ),
                  },
                  {
                    key: "service",
                    label: "Requested Service & Rate",
                    render: (r) => (
                      <div>
                        <p className="font-bold text-zinc-900 text-xs">{r.requestedChanges?.name || "Service"}</p>
                        <p className="text-[11px] text-zinc-600">
                          ₹{r.requestedChanges?.price ?? 0} /{r.requestedChanges?.unit || "pc"} ·{" "}
                          {r.requestedChanges?.turnaroundHours ?? 24}h
                        </p>
                      </div>
                    ),
                  },
                  {
                    key: "reason",
                    label: "Notes",
                    render: (r) => <span className="text-xs text-zinc-600">{r.reason || "—"}</span>,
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
                          className="h-8 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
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
                          className="h-8 rounded-xl border-rose-200 bg-rose-50 text-rose-800 hover:bg-rose-100 text-xs font-bold"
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

          {/* TAB: RIDER MATRIX */}
          {activeTab === "riders_matrix" && (
            <div className="mt-4">
              <DataTable
                loading={intelQuery.isLoading}
                rows={allIntelligence}
                emptyMessage="No services found."
                columns={[
                  {
                    key: "service",
                    label: "Service Category",
                    render: (s) => (
                      <div>
                        <p className="font-bold text-zinc-900 text-xs">{s.name}</p>
                        <p className="text-[10px] text-zinc-500">{s.category}</p>
                      </div>
                    ),
                  },
                  {
                    key: "riders",
                    label: "Dispatched Captains",
                    render: (s) =>
                      s.assignedRiders.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {s.assignedRiders.map((r: ServiceRider) => (
                            <span
                              key={r.riderId}
                              className="inline-flex items-center gap-1 rounded-full border border-zinc-200 bg-zinc-50 px-2.5 py-0.5 text-[11px] font-bold text-zinc-900"
                            >
                              <Bike className="size-3 text-emerald-700" />
                              <span>{r.name}</span>
                              <span className="text-zinc-500">({r.tripsForThisService})</span>
                              {r.phone && (
                                <a href={`tel:${r.phone}`} onClick={(e) => e.stopPropagation()} className="text-emerald-700">
                                  <Phone className="size-2.5" />
                                </a>
                              )}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span className="text-xs text-zinc-400">No dispatches logged yet</span>
                      ),
                  },
                  {
                    key: "detail",
                    label: "Inspect",
                    render: (s) => (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => navigate({ to: "/services/$serviceId", params: { serviceId: s.id } })}
                        className="h-7 rounded-lg border-zinc-200 bg-white text-[11px] font-bold text-zinc-900"
                      >
                        <ExternalLink className="size-3 mr-1" /> Open 360°
                      </Button>
                    ),
                  },
                ]}
              />
            </div>
          )}
        </SectionCard>
      </div>

      {/* QUICK 360 DRAWER SHEET */}
      <Sheet open={Boolean(drawerService)} onOpenChange={(open) => !open && setDrawerService(null)}>
        <SheetContent side="right" className="w-full sm:max-w-3xl overflow-y-auto bg-zinc-50 text-zinc-900 border-zinc-200 p-5">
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
                navigate({ to: "/services/$serviceId", params: { serviceId: sid } });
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
        <DialogContent className="max-w-md bg-white text-zinc-900 border-zinc-200">
          <DialogHeader>
            <DialogTitle className="text-sm font-black text-rose-800 flex items-center gap-1.5">
              <XCircle className="size-4" /> Reject Service Request
            </DialogTitle>
            <DialogDescription className="text-xs text-zinc-500">
              Explain why this store service submission cannot be approved.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div>
              <Label className="text-xs font-bold text-zinc-800">Rejection Feedback</Label>
              <Input
                value={rejectReasonInput}
                onChange={(e) => setRejectReasonInput(e.target.value)}
                placeholder="Reason for rejection..."
                className="mt-1 h-9 text-xs bg-white text-zinc-900"
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setRejectingRequest(null)}
              className="rounded-xl border-zinc-200 bg-white text-xs font-bold text-zinc-900"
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
              className="rounded-xl bg-rose-600 text-white hover:bg-rose-700 text-xs font-bold"
            >
              Reject Request
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AdminShell>
  );
}


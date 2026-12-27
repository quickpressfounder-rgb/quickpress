import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  Award,
  BarChart3,
  Bike,
  Building2,
  CheckCircle2,
  ExternalLink,
  IndianRupee,
  MapPin,
  Package,
  PackageCheck,
  PauseCircle,
  Pencil,
  Phone,
  PlayCircle,
  Save,
  Settings,
  Star,
  Trash2,
  UploadCloud,
  Users,
  Zap,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/shared/ui/tabs";
import { DetailRow, StatusPill } from "../components/AdminUI";
import {
  AdaptiveDistributionChart,
  EyrisRevenueOrdersChart,
} from "../components/AdminCharts";
import { PanelCard, TappableKpiTile } from "../components/layout/PagePrimitives";
import {
  deletePartnerServiceRate,
  promoteRecordedService,
  togglePartnerServiceStatus,
  toggleServiceStatus,
  updatePartnerServiceRate,
  updateService,
  type OfferingPartnerInfo,
  type ServiceIntelligence,
  type ServiceRider,
} from "../api/services";
import { formatServiceInr } from "../lib/services-kpis";
import { EditPartnerRateDialog } from "./-service-dialogs";
import { ServiceCategoryIcon } from "./-service-icons";

/** Shared Service 360° Workspace in clean Eyris UI used by /services/$serviceId and Quick Drawer. */
export function Service360Workspace({
  service,
  fullPage = false,
  onOpenFullPage,
  onSync,
  onRequestDelete,
}: {
  service: ServiceIntelligence;
  fullPage?: boolean;
  onOpenFullPage?: () => void;
  onSync?: (overridePrice: boolean) => void;
  onRequestDelete?: () => void;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState("overview");
  const [isEditingSpecs, setIsEditingSpecs] = useState(false);
  const [editingStoreRate, setEditingStoreRate] = useState<OfferingPartnerInfo | null>(null);
  const [editForm, setEditForm] = useState({
    name: service.name,
    price: service.basePrice,
    expressPrice: service.expressPrice || Math.round((service.basePrice || 0) * 1.4),
    unit: service.unit,
    turnaroundHours: service.turnaroundHours || 24,
    expressAvailable: Boolean(service.expressAvailable),
    popular: Boolean(service.popular),
    description: service.description || "",
    image: service.image || "",
  });

  useEffect(() => {
    setEditForm({
      name: service.name,
      price: service.basePrice,
      expressPrice: service.expressPrice || Math.round((service.basePrice || 0) * 1.4),
      unit: service.unit,
      turnaroundHours: service.turnaroundHours || 24,
      expressAvailable: Boolean(service.expressAvailable),
      popular: Boolean(service.popular),
      description: service.description || "",
      image: service.image || "",
    });
    setIsEditingSpecs(false);
  }, [service.id]);

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ["admin", "services"] });
    void queryClient.invalidateQueries({ queryKey: ["admin", "service-categories"] });
    void queryClient.invalidateQueries({ queryKey: ["admin", "partner-services"] });
  };

  const promoteMutation = useMutation({
    mutationFn: () =>
      promoteRecordedService({
        name: service.name,
        category: service.category,
        unit: service.unit,
        price: service.priceSpread?.avg || service.basePrice || 0,
        turnaroundHours: service.turnaroundHours || 24,
        syncToPartners: false,
      }),
    onSuccess: (res) => {
      toast.success(
        res.alreadyMaster
          ? `"${service.name}" is already in Master Catalog.`
          : `"${service.name}" promoted to Master Catalog!`
      );
      invalidateAll();
      if (res.service?._id) {
        void navigate({
          to: "/services/$serviceId",
          params: { serviceId: String(res.service._id) },
          replace: true,
        });
      }
    },
    onError: () => toast.error("Failed to promote service to Master Catalog."),
  });

  const updateSpecsMutation = useMutation({
    mutationFn: (payload: typeof editForm) => updateService(service.id, payload),
    onSuccess: () => {
      toast.success("Service specifications saved & synced!");
      setIsEditingSpecs(false);
      invalidateAll();
    },
    onError: () => toast.error("Only Master Catalog services can be edited directly — promote first."),
  });

  const statusToggleMutation = useMutation({
    mutationFn: () =>
      toggleServiceStatus(service.id, service.status === "Active" ? "Inactive" : "Active"),
    onSuccess: () => {
      toast.success(service.status === "Active" ? "Service paused across catalog" : "Service activated live");
      invalidateAll();
    },
    onError: () => toast.error("Promote to Master Catalog first to toggle global status."),
  });

  const partnerRateSaveMutation = useMutation({
    mutationFn: ({ psId, price, turnaroundHours }: { psId: string; price: number; turnaroundHours: number }) =>
      updatePartnerServiceRate(psId, { price, turnaroundHours }),
    onSuccess: () => {
      toast.success("Partner store rate updated!");
      setEditingStoreRate(null);
      invalidateAll();
    },
    onError: () => toast.error("Failed to update partner store rate."),
  });

  const partnerToggleMutation = useMutation({
    mutationFn: ({ psId, nextAction }: { psId: string; nextAction: "activate" | "disable" }) =>
      togglePartnerServiceStatus(psId, nextAction),
    onSuccess: () => {
      toast.success("Store service status updated.");
      invalidateAll();
    },
  });

  const partnerRemoveMutation = useMutation({
    mutationFn: (psId: string) => deletePartnerServiceRate(psId),
    onSuccess: () => {
      toast.success("Removed service from partner store menu.");
      invalidateAll();
    },
  });

  const funnel = service.stageFunnel || {
    placed: 0,
    pickedUp: 0,
    processing: 0,
    delivered: service.financials.completedOrders,
    cancelled: service.financials.cancelledOrders,
    refunded: service.financials.refundedOrders || 0,
  };
  const spread = service.priceSpread || {
    min: service.basePrice,
    avg: service.basePrice,
    max: service.basePrice,
  };
  const offeringPartners = service.offeringPartners || [];
  const areaPincodes = service.areaPincodes || [];
  const customers = service.customerLeaderboard || [];
  const reviews = service.reviews || [];
  const dailyChartData = (service.dailyTrend || []).map((d) => ({
    date: d.date,
    orders: d.orders,
    revenue: d.revenue,
    partnerPayout: 0,
    riderPayout: 0,
    profit: 0,
  }));

  const isMaster = service.sourceType !== "Order Recorded" && service.sourceType !== "Store Custom";

  return (
    <div className="space-y-5 text-[#171717]">
      {/* Hero Control Card */}
      <div className="rounded-lg border border-[#e5e5e5] bg-white p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="flex size-14 shrink-0 items-center justify-center rounded-lg border border-[#e5e5e5] bg-[#fafafa] text-[#286cf0] font-semibold overflow-hidden">
              {service.image ? (
                <img src={service.image} alt={service.name} className="size-full object-cover" />
              ) : (
                <ServiceCategoryIcon icon={service.icon} category={service.category} className="size-6" />
              )}
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-[18px] font-semibold text-[#171717]">{service.name}</h2>
                <StatusPill value={service.status} />
                <span className="rounded-md border border-[#e5e5e5] bg-[#fafafa] px-2 py-0.5 text-[11px] font-medium text-[#717680]">
                  {service.sourceType || "Master Catalog"}
                </span>
                <span className="rounded-md border border-[#e5e5e5] bg-white px-2 py-0.5 text-[11px] font-mono text-[#717680]">
                  {service.id}
                </span>
              </div>
              <p className="text-xs text-[#717680] mt-1">
                Category: <strong className="text-[#171717]">{service.category}</strong> · Store Rates:{" "}
                <strong className="text-[#171717]">
                  {spread.min > 0
                    ? `₹${spread.min}–₹${spread.max}/${service.unit}`
                    : `Partner-Defined /${service.unit}`}
                </strong>{" "}
                · SLA: <strong className="text-[#171717]">{service.sla}</strong>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {!fullPage && onOpenFullPage && (
              <Button
                size="sm"
                variant="outline"
                onClick={onOpenFullPage}
                className="h-8 rounded-lg border-[#d5d7da] bg-white text-xs font-medium text-[#171717]"
              >
                <ExternalLink className="size-3.5 mr-1" />
                Full Page
              </Button>
            )}
            {service.canPromoteToMaster && (
              <Button
                size="sm"
                disabled={promoteMutation.isPending}
                onClick={() => promoteMutation.mutate()}
                className="h-8 rounded-lg bg-[#286cf0] text-xs font-medium text-white hover:bg-[#1e5cd6]"
              >
                <UploadCloud className="size-3.5 mr-1" />
                {promoteMutation.isPending ? "Promoting..." : "Add to Master Catalog"}
              </Button>
            )}
            {isMaster && (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={statusToggleMutation.isPending}
                  onClick={() => statusToggleMutation.mutate()}
                  className="h-8 rounded-lg border-[#d5d7da] bg-white text-xs font-medium text-[#171717]"
                >
                  {service.status === "Active" ? (
                    <>
                      <PauseCircle className="size-3.5 mr-1 text-amber-600" />
                      Pause
                    </>
                  ) : (
                    <>
                      <PlayCircle className="size-3.5 mr-1 text-[#00a85b]" />
                      Activate
                    </>
                  )}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setIsEditingSpecs((v) => !v)}
                  className="h-8 rounded-lg border-[#d5d7da] bg-white text-xs font-medium text-[#171717]"
                >
                  <Pencil className="size-3.5 mr-1" />
                  {isEditingSpecs ? "View Analytics" : "Edit Specs"}
                </Button>
                {onSync && (
                  <Button
                    size="sm"
                    onClick={() => onSync(false)}
                    className="h-8 rounded-lg bg-[#286cf0] text-xs font-medium text-white hover:bg-[#1e5cd6]"
                  >
                    <Zap className="size-3.5 mr-1" />
                    Sync Stores
                  </Button>
                )}
                {onRequestDelete && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={onRequestDelete}
                    className="h-8 rounded-lg border-[#eb4137]/30 bg-white text-xs font-medium text-[#eb4137] hover:bg-[#eb4137]/5"
                  >
                    <Trash2 className="size-3.5 mr-1" />
                    Delete
                  </Button>
                )}
              </>
            )}
          </div>
        </div>

        {/* 8 Eyris Double-Layered Metrics Answering Kitne Sell Hua, Kitne Logo Ne Liya, Top Partner, Top Rider, Top Area */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-[#e5e5e5]">
          <TappableKpiTile
            label="Total Units Sold (Kitne Sell Hua)"
            value={`${Number(service.unitsSold || 0).toLocaleString("en-IN")} ${service.unit}`}
            subtext={`${service.deliveredUnits || 0} delivered · ${service.inFlightUnits || 0} active`}
            icon={<PackageCheck className="size-4" />}
            onClick={() => setActiveTab("overview")}
          />
          <TappableKpiTile
            label="Unique Customers (Kitne Logo Ne Liya)"
            value={Number(service.uniqueCustomersCount || 0).toLocaleString("en-IN")}
            subtext={`${service.repeatCustomersCount || 0} repeat buyers (${service.repeatRatePct || 0}%)`}
            icon={<Users className="size-4" />}
            onClick={() => setActiveTab("customers")}
          />
          <TappableKpiTile
            label="Realized Service GMV"
            value={formatServiceInr(service.financials.grossRevenue)}
            subtext={`${service.financials.completedOrders}/${service.financials.totalOrders} delivered · AOV ₹${service.financials.aov.toFixed(0)}`}
            icon={<IndianRupee className="size-4" />}
            onClick={() => setActiveTab("overview")}
          />
          <TappableKpiTile
            label="Platform Net Commission"
            value={formatServiceInr(service.financials.platformCommission)}
            subtext={`Partner share ${formatServiceInr(service.financials.partnerEarnings)}`}
            icon={<BarChart3 className="size-4" />}
            onClick={() => setActiveTab("partners")}
          />
          <TappableKpiTile
            label="Top Selling Area & Pincode"
            value={service.topAreaPin || "—"}
            subtext={service.topAreaLocality || "Zone demand"}
            icon={<MapPin className="size-4" />}
            onClick={() => setActiveTab("areas")}
          />
          <TappableKpiTile
            label="Top Partner Store"
            value={service.topPartnerName || "—"}
            subtext={`${service.partnerStoresCount}/${service.totalPartnerStores || 0} stores (${service.partnerAdoptionRate || 0}%)`}
            icon={<Building2 className="size-4" />}
            onClick={() => setActiveTab("partners")}
          />
          <TappableKpiTile
            label="Top Rider (Most Orders)"
            value={service.topRiderName || "—"}
            subtext={`${service.topRiderOrders || 0} orders handled (${service.assignedRiders.length} active fleet)`}
            icon={<Bike className="size-4" />}
            onClick={() => setActiveTab("riders")}
          />
          <TappableKpiTile
            label="Service Quality Rating"
            value={`★ ${service.avgRating || 5.0}`}
            subtext={`${service.reviewsCount || 0} verified order reviews`}
            icon={<Award className="size-4" />}
            onClick={() => setActiveTab("orders")}
          />
        </div>
      </div>

      {isEditingSpecs ? (
        <PanelCard title="Edit Master Service Specifications" icon={<Pencil className="size-4" />}>
          <div className="grid sm:grid-cols-2 gap-3 text-xs">
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-[#717680]">Service Name</label>
              <Input
                value={editForm.name}
                onChange={(e) => setEditForm((p) => ({ ...p, name: e.target.value }))}
                className="h-9 text-xs bg-white border-[#d5d7da]"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-[#717680]">Unit</label>
              <Input
                value={editForm.unit}
                onChange={(e) => setEditForm((p) => ({ ...p, unit: e.target.value }))}
                className="h-9 text-xs bg-white border-[#d5d7da]"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-[#717680]">Turnaround SLA (Hours)</label>
              <Input
                type="number"
                value={editForm.turnaroundHours}
                onChange={(e) => setEditForm((p) => ({ ...p, turnaroundHours: parseInt(e.target.value, 10) || 24 }))}
                className="h-9 text-xs bg-white border-[#d5d7da]"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-[#717680]">Image URL</label>
              <Input
                value={editForm.image}
                onChange={(e) => setEditForm((p) => ({ ...p, image: e.target.value }))}
                className="h-9 text-xs bg-white border-[#d5d7da]"
              />
            </div>
            <div className="sm:col-span-2 flex items-center gap-5 pt-1">
              <label className="flex items-center gap-1.5 text-xs font-medium text-[#171717] cursor-pointer">
                <input
                  type="checkbox"
                  checked={editForm.expressAvailable}
                  onChange={(e) => setEditForm((p) => ({ ...p, expressAvailable: e.target.checked }))}
                />
                <span>Express Available</span>
              </label>
              <label className="flex items-center gap-1.5 text-xs font-medium text-[#171717] cursor-pointer">
                <input
                  type="checkbox"
                  checked={editForm.popular}
                  onChange={(e) => setEditForm((p) => ({ ...p, popular: e.target.checked }))}
                />
                <span>Popular Featured Tag</span>
              </label>
            </div>
            <div className="sm:col-span-2 space-y-1">
              <label className="text-[11px] font-medium text-[#717680]">Description</label>
              <Input
                value={editForm.description}
                onChange={(e) => setEditForm((p) => ({ ...p, description: e.target.value }))}
                className="h-9 text-xs bg-white border-[#d5d7da]"
              />
            </div>
          </div>

          <div className="flex gap-2 pt-4">
            <Button
              className="rounded-lg bg-[#286cf0] hover:bg-[#1e5cd6] text-xs font-medium h-9 text-white"
              onClick={() => updateSpecsMutation.mutate(editForm)}
              disabled={updateSpecsMutation.isPending}
            >
              <Save className="size-3.5 mr-1.5" />
              {updateSpecsMutation.isPending ? "Saving..." : "Save Service Changes"}
            </Button>
            <Button
              variant="outline"
              className="rounded-lg border-[#d5d7da] bg-white text-[#171717] text-xs font-medium h-9"
              onClick={() => setIsEditingSpecs(false)}
            >
              Cancel
            </Button>
          </div>
        </PanelCard>
      ) : (
        <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
          <TabsList className="flex flex-wrap h-auto gap-1 bg-[#f5f5f5] border border-[#e5e5e5] p-1 rounded-lg">
            <TabsTrigger value="overview" className="text-xs font-medium rounded-md data-[state=active]:bg-white data-[state=active]:text-[#171717]">
              <Activity className="size-3.5 mr-1.5" /> Overview &amp; Trend
            </TabsTrigger>
            <TabsTrigger value="areas" className="text-xs font-medium rounded-md data-[state=active]:bg-white data-[state=active]:text-[#171717]">
              <MapPin className="size-3.5 mr-1.5" /> Areas &amp; PINs ({areaPincodes.length})
            </TabsTrigger>
            <TabsTrigger value="customers" className="text-xs font-medium rounded-md data-[state=active]:bg-white data-[state=active]:text-[#171717]">
              <Users className="size-3.5 mr-1.5" /> Customers ({customers.length})
            </TabsTrigger>
            <TabsTrigger value="riders" className="text-xs font-medium rounded-md data-[state=active]:bg-white data-[state=active]:text-[#171717]">
              <Bike className="size-3.5 mr-1.5" /> Top Riders ({service.assignedRiders.length})
            </TabsTrigger>
            <TabsTrigger value="partners" className="text-xs font-medium rounded-md data-[state=active]:bg-white data-[state=active]:text-[#171717]">
              <Building2 className="size-3.5 mr-1.5" /> Partner Stores ({offeringPartners.length})
            </TabsTrigger>
            <TabsTrigger value="orders" className="text-xs font-medium rounded-md data-[state=active]:bg-white data-[state=active]:text-[#171717]">
              <Package className="size-3.5 mr-1.5" /> Orders &amp; Reviews ({service.recentOrders.length})
            </TabsTrigger>
            <TabsTrigger value="specs" className="text-xs font-medium rounded-md data-[state=active]:bg-white data-[state=active]:text-[#171717]">
              <Settings className="size-3.5 mr-1.5" /> Specs &amp; Sync
            </TabsTrigger>
          </TabsList>

          {/* TAB 1: DAILY TREND + FUNNEL + PAYOUT SPLIT */}
          <TabsContent value="overview" className="space-y-4">
            <PanelCard
              title={`${service.name} — Daily Revenue & Bookings`}
              description="Daily trajectory across all scoped orders"
            >
              <EyrisRevenueOrdersChart data={dailyChartData} loading={false} />
            </PanelCard>

            <PanelCard
              title="Service Order Lifecycle & Stage Funnel"
              description="Mutually-exclusive stage snapshot across bookings"
            >
              <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5 tabular-nums">
                <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3">
                  <p className="text-[11px] font-medium text-[#717680]">Placed</p>
                  <p className="text-lg font-semibold text-[#171717] mt-1">{funnel.placed}</p>
                </div>
                <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3">
                  <p className="text-[11px] font-medium text-[#717680]">Picked Up</p>
                  <p className="text-lg font-semibold text-[#171717] mt-1">{funnel.pickedUp}</p>
                </div>
                <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3">
                  <p className="text-[11px] font-medium text-[#717680]">In Process / OFD</p>
                  <p className="text-lg font-semibold text-[#286cf0] mt-1">{funnel.processing}</p>
                </div>
                <div className="rounded-lg border border-[#00a85b]/30 bg-[#00a85b]/5 p-3">
                  <p className="text-[11px] font-medium text-[#00a85b]">Delivered</p>
                  <p className="text-lg font-semibold text-[#00a85b] mt-1">{funnel.delivered}</p>
                </div>
                <div className="rounded-lg border border-[#eb4137]/30 bg-[#eb4137]/5 p-3">
                  <p className="text-[11px] font-medium text-[#eb4137]">Cancelled</p>
                  <p className="text-lg font-semibold text-[#eb4137] mt-1">{funnel.cancelled}</p>
                </div>
                <div className="rounded-lg border border-amber-300/60 bg-amber-50 p-3">
                  <p className="text-[11px] font-medium text-amber-800">Refunded</p>
                  <p className="text-lg font-semibold text-amber-800 mt-1">{funnel.refunded || 0}</p>
                </div>
              </div>
            </PanelCard>
          </TabsContent>

          {/* TAB 2: AREA & PINCODE BREAKDOWN */}
          <TabsContent value="areas" className="space-y-4">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-5">
                <PanelCard title="Zone Demand Split" description="GMV concentration across PINs">
                  <AdaptiveDistributionChart
                    data={areaPincodes.map((a) => ({ label: `${a.pincode} · ${a.city}`, value: a.grossRevenue }))}
                    loading={false}
                    mode="ring"
                    centerLabel="Service GMV"
                    valueFormat="inr"
                  />
                </PanelCard>
              </div>
              <div className="lg:col-span-7">
                <PanelCard title="Area & Pincode Breakdown" description="Exact PINs & localities ordering this service">
                  <div className="overflow-x-auto rounded-lg border border-[#e5e5e5]">
                    <table className="table-default">
                      <thead>
                        <tr>
                          <th>Pincode &amp; Area</th>
                          <th>City</th>
                          <th>Units</th>
                          <th>Buyers</th>
                          <th>Orders</th>
                          <th>GMV</th>
                        </tr>
                      </thead>
                      <tbody>
                        {areaPincodes.map((ap) => (
                          <tr key={`${ap.pincode}-${ap.city}`}>
                            <td>
                              <p className="font-semibold text-[#171717]">{ap.pincode}</p>
                              <p className="text-[11px] text-[#717680]">{ap.areaLabel}</p>
                            </td>
                            <td>{ap.city}</td>
                            <td className="tabular-nums font-medium">{ap.unitsSold}</td>
                            <td className="tabular-nums">{ap.uniqueCustomers}</td>
                            <td className="tabular-nums">{ap.totalOrders} ({ap.completedOrders} dlv)</td>
                            <td className="tabular-nums font-semibold text-[#171717]">
                              {formatServiceInr(ap.grossRevenue)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {areaPincodes.length === 0 ? (
                      <div className="p-8 text-center text-xs text-[#717680]">No area orders recorded yet.</div>
                    ) : null}
                  </div>
                </PanelCard>
              </div>
            </div>
          </TabsContent>

          {/* TAB 3: CUSTOMERS ("KITNE LOGO NE LIYA") */}
          <TabsContent value="customers">
            <PanelCard
              title={`Customers Buying "${service.name}" (${customers.length})`}
              description="Unique buyers ranked by total spend & repeat purchases"
            >
              <div className="overflow-x-auto rounded-lg border border-[#e5e5e5]">
                <table className="table-default">
                  <thead>
                    <tr>
                      <th>Customer</th>
                      <th>City · PIN</th>
                      <th>Orders</th>
                      <th>Units Bought</th>
                      <th>Total Spend</th>
                      <th className="text-right">Dossier</th>
                    </tr>
                  </thead>
                  <tbody>
                    {customers.map((c) => (
                      <tr key={c.customerId}>
                        <td>
                          <p className="font-semibold text-[#171717]">{c.name}</p>
                          <p className="text-[11px] text-[#717680]">{c.phone || c.customerId}</p>
                        </td>
                        <td>{c.city} · {c.pincode}</td>
                        <td className="tabular-nums">
                          {c.ordersCount}{" "}
                          {c.isRepeat ? (
                            <span className="ml-1 rounded-md bg-[#00a85b]/10 px-1.5 py-0.5 text-[10px] font-medium text-[#00a85b]">
                              Repeat
                            </span>
                          ) : null}
                        </td>
                        <td className="tabular-nums font-medium">{c.unitsBought} {service.unit}</td>
                        <td className="tabular-nums font-semibold text-[#171717]">{formatServiceInr(c.totalSpent)}</td>
                        <td className="text-right">
                          <button
                            type="button"
                            onClick={() =>
                              void navigate({
                                to: "/crm/$entityType/$entityId" as any,
                                params: { entityType: "customer", entityId: c.customerId } as any,
                              })
                            }
                            className="inline-flex items-center gap-1 rounded-md border border-[#d5d7da] bg-white px-2.5 py-1 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
                          >
                            CRM 360° <ExternalLink className="size-3" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {customers.length === 0 ? (
                  <div className="p-8 text-center text-xs text-[#717680]">No customer orders recorded for this service yet.</div>
                ) : null}
              </div>
            </PanelCard>
          </TabsContent>

          {/* TAB 4: TOP RIDERS ("KIS RIDER NE SABSE JADA ORDER LIYE") */}
          <TabsContent value="riders">
            <PanelCard
              title={`Riders & Captains Handling "${service.name}"`}
              description="Sorted by total unique orders handled across Pickup, Delivery & Own-Fleet legs"
            >
              <div className="overflow-x-auto rounded-lg border border-[#e5e5e5]">
                <table className="table-default">
                  <thead>
                    <tr>
                      <th>Rider / Captain</th>
                      <th>Fleet Mode</th>
                      <th>Vehicle &amp; Plate</th>
                      <th>Pickups</th>
                      <th>Deliveries</th>
                      <th>Orders Handled</th>
                      <th>Units</th>
                      <th>Service Earnings</th>
                      <th className="text-right">Contact</th>
                    </tr>
                  </thead>
                  <tbody>
                    {service.assignedRiders.map((r: ServiceRider) => (
                      <tr key={r.riderId}>
                        <td>
                          <p className="font-semibold text-[#171717]">{r.name}</p>
                          <p className="text-[11px] font-mono text-[#717680]">{r.riderId}</p>
                        </td>
                        <td>{r.fleetType || "QuickPress Captain"}</td>
                        <td>{r.vehicle} · {r.plate}</td>
                        <td className="tabular-nums">{r.pickupLegs ?? 0}</td>
                        <td className="tabular-nums">{r.deliveryLegs ?? 0}</td>
                        <td className="tabular-nums font-semibold text-[#171717]">{r.tripsForThisService}</td>
                        <td className="tabular-nums">{r.unitsCarried ?? 0}</td>
                        <td className="tabular-nums font-semibold text-[#00a85b]">
                          {formatServiceInr(r.earningsForThisService)}
                        </td>
                        <td className="text-right">
                          {r.phone ? (
                            <a
                              href={`tel:${r.phone}`}
                              className="inline-flex size-7 items-center justify-center rounded-md border border-[#d5d7da] bg-white text-[#171717] hover:bg-[#fafafa]"
                            >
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
                {service.assignedRiders.length === 0 ? (
                  <div className="p-8 text-center text-xs text-[#717680]">No dispatches logged for this service yet.</div>
                ) : null}
              </div>
            </PanelCard>
          </TabsContent>

          {/* TAB 5: PARTNER STORES & RATE CARDS */}
          <TabsContent value="partners">
            <PanelCard
              title={`Partner Stores Selling "${service.name}" (${offeringPartners.length})`}
              description="Stores ranked by revenue & inline rate card governance"
              actions={
                isMaster && onSync ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => onSync(false)}
                    className="h-7 rounded-md border-[#d5d7da] bg-white text-xs font-medium text-[#171717]"
                  >
                    <Zap className="size-3 mr-1 text-[#286cf0]" /> Push to Missing Stores
                  </Button>
                ) : null
              }
            >
              <div className="overflow-x-auto rounded-lg border border-[#e5e5e5]">
                <table className="table-default">
                  <thead>
                    <tr>
                      <th>Partner Store</th>
                      <th>City</th>
                      <th>Store Rate</th>
                      <th>Units</th>
                      <th>Orders</th>
                      <th>GMV</th>
                      <th>Status</th>
                      <th className="text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {offeringPartners.map((op) => (
                      <tr key={op.partnerId}>
                        <td>
                          <button
                            type="button"
                            onClick={() =>
                              void navigate({
                                to: "/partners/$partnerId" as any,
                                params: { partnerId: op.partnerId } as any,
                              })
                            }
                            className="text-left font-semibold text-[#171717] hover:text-[#286cf0] cursor-pointer"
                          >
                            {op.partnerName}
                          </button>
                          <p className="text-[11px] font-mono text-[#717680]">{op.partnerId}</p>
                        </td>
                        <td>{op.city}</td>
                        <td className="tabular-nums font-semibold">₹{op.price} /{service.unit}</td>
                        <td className="tabular-nums">{op.unitsSold ?? 0}</td>
                        <td className="tabular-nums">{op.ordersCount}</td>
                        <td className="tabular-nums font-semibold text-[#171717]">{formatServiceInr(op.revenue)}</td>
                        <td><StatusPill value={op.status} /></td>
                        <td className="text-right">
                          {op.id ? (
                            <div className="inline-flex items-center gap-1">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => setEditingStoreRate(op)}
                                className="h-7 rounded-md border-[#d5d7da] bg-white text-[11px] font-medium text-[#171717]"
                              >
                                Edit Rate
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() =>
                                  partnerToggleMutation.mutate({
                                    psId: op.id!,
                                    nextAction: op.enabled ? "disable" : "activate",
                                  })
                                }
                                className="h-7 rounded-md border-[#d5d7da] bg-white text-[11px] font-medium text-[#171717]"
                              >
                                {op.enabled ? "Pause" : "Enable"}
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => partnerRemoveMutation.mutate(op.id!)}
                                className="h-7 rounded-md border-[#eb4137]/30 bg-white text-[11px] font-medium text-[#eb4137]"
                              >
                                <Trash2 className="size-3" />
                              </Button>
                            </div>
                          ) : (
                            <span className="text-[11px] text-[#717680]">Historical order link</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {offeringPartners.length === 0 ? (
                  <div className="p-8 text-center text-xs text-[#717680]">
                    No partner store rate card linked yet.
                  </div>
                ) : null}
              </div>
            </PanelCard>
          </TabsContent>

          {/* TAB 6: ORDERS & REVIEWS */}
          <TabsContent value="orders" className="space-y-4">
            <PanelCard title={`Orders Including "${service.name}" (${service.recentOrders.length})`}>
              <div className="overflow-x-auto rounded-lg border border-[#e5e5e5]">
                <table className="table-default">
                  <thead>
                    <tr>
                      <th>Order</th>
                      <th>Customer</th>
                      <th>City · PIN</th>
                      <th>Store · Captain</th>
                      <th>Units</th>
                      <th>Amount</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {service.recentOrders.map((o) => (
                      <tr
                        key={o.id}
                        onClick={() =>
                          void navigate({
                            to: "/orders/$orderId" as any,
                            params: { orderId: o.code } as any,
                          })
                        }
                        className="cursor-pointer"
                      >
                        <td className="font-semibold text-[#286cf0]">{o.code}</td>
                        <td>{o.customer}</td>
                        <td>{o.city || "—"} · {o.pincode || "—"}</td>
                        <td>
                          <p className="font-medium text-[#171717]">{o.partner}</p>
                          <p className="text-[11px] text-[#717680]">{o.rider}</p>
                        </td>
                        <td className="tabular-nums">{o.units ?? 1}</td>
                        <td className="tabular-nums font-semibold text-[#171717]">{formatServiceInr(o.amount)}</td>
                        <td className="capitalize text-xs font-medium text-[#171717]">{o.status.replace(/_/g, " ")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {service.recentOrders.length === 0 ? (
                  <div className="p-8 text-center text-xs text-[#717680]">No orders placed yet.</div>
                ) : null}
              </div>
            </PanelCard>

            <PanelCard title={`Verified Reviews & Feedback (${reviews.length})`} icon={<Star className="size-4 text-amber-500" />}>
              <div className="divide-y divide-[#e5e5e5]">
                {reviews.map((rv) => (
                  <div key={rv.id} className="py-3 flex flex-wrap items-start justify-between gap-3 text-xs">
                    <div>
                      <p className="font-semibold text-[#171717]">
                        ★ {rv.rating} · {rv.orderCode} ({rv.author})
                      </p>
                      <p className="text-[#717680] mt-0.5">{rv.comment || "Rated via verified order"}</p>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {rv.tags.map((t) => (
                        <span key={t} className="rounded-md border border-[#e5e5e5] bg-[#fafafa] px-2 py-0.5 text-[11px] text-[#717680]">
                          {t}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
                {reviews.length === 0 ? (
                  <div className="py-6 text-center text-xs text-[#717680]">No order reviews linked to this service yet.</div>
                ) : null}
              </div>
            </PanelCard>
          </TabsContent>

          {/* TAB 7: SPECS & SYNC HEALTH */}
          <TabsContent value="specs">
            <PanelCard title="Specifications & Sync Verification" icon={<CheckCircle2 className="size-4 text-[#00a85b]" />}>
              <div className="space-y-1">
                <DetailRow label="Service Identifier" value={<span className="font-mono text-[#171717]">{service.id}</span>} />
                <DetailRow label="Catalog Source" value={service.sourceType || "Master Catalog"} />
                <DetailRow label="Category" value={service.category} />
                <DetailRow
                  label="Store Pricing Spread"
                  value={
                    spread.min > 0
                      ? `₹${spread.min} – ₹${spread.max} / ${service.unit} (Avg ₹${spread.avg})`
                      : `Partner-Defined / ${service.unit}`
                  }
                />
                <DetailRow label="Turnaround SLA" value={service.sla} />
                <DetailRow label="Minimum Quantity" value={String(service.minQuantity || 1)} />
                <DetailRow label="Express Add-On" value={service.expressAvailable ? "Supported" : "Disabled"} />
                <DetailRow label="Description" value={service.description || "Standard garment care."} />
                <DetailRow
                  label="Global Sync Status"
                  value={
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#00a85b]">
                      <CheckCircle2 className="size-3.5" />
                      {service.syncHealth?.inAdminDb ? "In Master DB" : "Order/Store Recorded"} · {offeringPartners.length} Store(s)
                    </span>
                  }
                />
              </div>
            </PanelCard>
          </TabsContent>
        </Tabs>
      )}

      {editingStoreRate && editingStoreRate.id && (
        <EditPartnerRateDialog
          item={{
            partnerName: editingStoreRate.partnerName,
            name: service.name,
            price: editingStoreRate.price,
            turnaroundHours: editingStoreRate.turnaroundHours,
          }}
          onClose={() => setEditingStoreRate(null)}
          isSaving={partnerRateSaveMutation.isPending}
          onSave={(price, turnaroundHours) =>
            partnerRateSaveMutation.mutate({ psId: editingStoreRate.id!, price, turnaroundHours })
          }
        />
      )}
    </div>
  );
}

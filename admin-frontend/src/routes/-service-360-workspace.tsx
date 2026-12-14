import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  BarChart3,
  Bike,
  Building2,
  CheckCircle2,
  ExternalLink,
  MapPin,
  Package,
  PauseCircle,
  Pencil,
  Phone,
  PlayCircle,
  Save,
  Settings,
  Trash2,
  Zap,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/shared/ui/tabs";
import { DetailRow, StatusPill } from "../components/AdminUI";
import {
  deletePartnerServiceRate,
  togglePartnerServiceStatus,
  toggleServiceStatus,
  updatePartnerServiceRate,
  updateService,
  type OfferingPartnerInfo,
  type ServiceIntelligence,
  type ServiceRider,
} from "../api/services";
import { EditPartnerRateDialog } from "./-service-dialogs";
import { ServiceCategoryIcon } from "./-service-icons";

/** Shared 360° Workspace used by both /services/$serviceId page and Quick Drawer. */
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
    queryClient.invalidateQueries({ queryKey: ["admin", "services"] });
    queryClient.invalidateQueries({ queryKey: ["admin", "service-categories"] });
    queryClient.invalidateQueries({ queryKey: ["admin", "partner-services"] });
  };

  const updateSpecsMutation = useMutation({
    mutationFn: (payload: typeof editForm) => updateService(service.id, payload),
    onSuccess: () => {
      toast.success("Service specifications saved & cache updated!");
      setIsEditingSpecs(false);
      invalidateAll();
    },
    onError: () => toast.error("Failed to save specifications."),
  });

  const statusToggleMutation = useMutation({
    mutationFn: () =>
      toggleServiceStatus(service.id, service.status === "Active" ? "Inactive" : "Active"),
    onSuccess: () => {
      toast.success(service.status === "Active" ? "Service paused across catalog" : "Service activated live");
      invalidateAll();
    },
    onError: () => toast.error("Failed to update status."),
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
  };
  const spread = service.priceSpread || {
    min: service.basePrice,
    avg: service.basePrice,
    max: service.basePrice,
  };
  const offeringPartners = service.offeringPartners || [];

  return (
    <div className="space-y-5 text-zinc-900">
      {/* Hero / Command Bar */}
      <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-[0_4px_20px_rgba(0,0,0,0.03)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="flex size-14 shrink-0 items-center justify-center rounded-2xl border border-emerald-200 bg-emerald-50 text-emerald-800 font-black text-base overflow-hidden">
              {service.image ? (
                <img src={service.image} alt={service.name} className="size-full object-cover" />
              ) : (
                <ServiceCategoryIcon icon={service.icon} category={service.category} className="size-6" />
              )}
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-lg font-black text-zinc-900">{service.name}</h2>
                <StatusPill value={service.status} />
                <span className="rounded-full border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-[10px] font-mono font-bold text-zinc-700">
                  {service.id}
                </span>
              </div>
              <p className="text-xs text-zinc-600 font-medium mt-1">
                Category: <strong className="text-zinc-900">{service.category}</strong> · Store Rates:{" "}
                <strong className="text-zinc-900">
                  {service.priceSpread && service.priceSpread.min > 0
                    ? `₹${service.priceSpread.min}–₹${service.priceSpread.max}/${service.unit}`
                    : `Partner-Set /${service.unit}`}
                </strong>{" "}
                · SLA: <strong className="text-zinc-900">{service.sla}</strong>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {!fullPage && onOpenFullPage && (
              <Button
                size="sm"
                variant="outline"
                onClick={onOpenFullPage}
                className="h-8 rounded-xl border-zinc-200 bg-white text-xs font-bold text-zinc-900 hover:bg-zinc-50"
              >
                <ExternalLink className="size-3.5 mr-1" />
                Full Page
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              disabled={statusToggleMutation.isPending}
              onClick={() => statusToggleMutation.mutate()}
              className="h-8 rounded-xl border-zinc-200 bg-white text-xs font-bold text-zinc-900 hover:bg-zinc-50"
            >
              {service.status === "Active" ? (
                <>
                  <PauseCircle className="size-3.5 mr-1 text-amber-700" />
                  Pause
                </>
              ) : (
                <>
                  <PlayCircle className="size-3.5 mr-1 text-emerald-700" />
                  Activate
                </>
              )}
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setIsEditingSpecs((v) => !v)}
              className="h-8 rounded-xl border-zinc-200 bg-white text-xs font-bold text-zinc-900 hover:bg-zinc-50"
            >
              <Pencil className="size-3.5 mr-1" />
              {isEditingSpecs ? "View Analytics" : "Edit Specs"}
            </Button>
            {onSync && (
              <Button
                size="sm"
                onClick={() => onSync(false)}
                className="h-8 rounded-xl bg-emerald-600 text-xs font-bold text-white hover:bg-emerald-700"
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
                className="h-8 rounded-xl border-rose-200 bg-rose-50 text-xs font-bold text-rose-800 hover:bg-rose-100"
              >
                <Trash2 className="size-3.5 mr-1" />
                Delete Everywhere
              </Button>
            )}
          </div>
        </div>

        {/* 5 Real Metric Tiles (tabular, white/zinc-50) */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 pt-2 border-t border-zinc-100 tabular-nums">
          <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-2.5">
            <p className="text-[10px] font-bold uppercase text-zinc-500">Gross Revenue</p>
            <p className="text-sm font-black text-emerald-700 mt-0.5">₹{service.financials.grossRevenue.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</p>
          </div>
          <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-2.5">
            <p className="text-[10px] font-bold uppercase text-zinc-500">Total Orders</p>
            <p className="text-sm font-black text-zinc-900 mt-0.5">{service.financials.totalOrders}</p>
          </div>
          <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-2.5">
            <p className="text-[10px] font-bold uppercase text-zinc-500">Partner Adoption</p>
            <p className="text-sm font-black text-zinc-900 mt-0.5">
              {service.partnerStoresCount} / {service.totalPartnerStores || 0} Stores
            </p>
          </div>
          <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-2.5">
            <p className="text-[10px] font-bold uppercase text-zinc-500">Store Price Spread</p>
            <p className="text-sm font-black text-zinc-900 mt-0.5">
              ₹{spread.min} – ₹{spread.max}
            </p>
          </div>
          <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-2.5">
            <p className="text-[10px] font-bold uppercase text-zinc-500">Avg Order Value</p>
            <p className="text-sm font-black text-zinc-900 mt-0.5">₹{service.financials.aov.toFixed(2)}</p>
          </div>
        </div>
      </div>

      {isEditingSpecs ? (
        <div className="rounded-2xl border border-zinc-200 bg-white p-5 space-y-4">
          <h4 className="text-xs font-black uppercase tracking-wider text-zinc-900 flex items-center gap-2">
            <Pencil className="size-4 text-emerald-700" />
            <span>Edit Service Specifications</span>
          </h4>
          <div className="grid sm:grid-cols-2 gap-3 text-xs">
            <div className="space-y-1">
              <label className="text-[11px] font-bold text-zinc-700">Service Name</label>
              <Input
                value={editForm.name}
                onChange={(e) => setEditForm((p) => ({ ...p, name: e.target.value }))}
                className="h-9 text-xs bg-white text-zinc-900"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-bold text-zinc-700">Pricing Model</label>
              <div className="h-9 rounded-md border border-zinc-200 bg-zinc-50 px-3 flex items-center text-xs font-bold text-zinc-700">
                Partner-Defined Store Rate
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-bold text-zinc-700">Unit</label>
              <Input
                value={editForm.unit}
                onChange={(e) => setEditForm((p) => ({ ...p, unit: e.target.value }))}
                className="h-9 text-xs bg-white text-zinc-900"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-bold text-zinc-700">Turnaround SLA (Hours)</label>
              <Input
                type="number"
                value={editForm.turnaroundHours}
                onChange={(e) => setEditForm((p) => ({ ...p, turnaroundHours: parseInt(e.target.value, 10) || 24 }))}
                className="h-9 text-xs bg-white text-zinc-900"
              />
            </div>
            <div className="sm:col-span-2 flex items-center gap-5 pt-1">
              <label className="flex items-center gap-1.5 text-xs font-bold text-zinc-900 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editForm.expressAvailable}
                  onChange={(e) => setEditForm((p) => ({ ...p, expressAvailable: e.target.checked }))}
                />
                <span>Express Available (₹{editForm.expressPrice})</span>
              </label>
              <label className="flex items-center gap-1.5 text-xs font-bold text-zinc-900 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editForm.popular}
                  onChange={(e) => setEditForm((p) => ({ ...p, popular: e.target.checked }))}
                />
                <span>Popular Tag</span>
              </label>
            </div>
            <div className="sm:col-span-2 space-y-1">
              <label className="text-[11px] font-bold text-zinc-700">Image URL</label>
              <Input
                value={editForm.image}
                onChange={(e) => setEditForm((p) => ({ ...p, image: e.target.value }))}
                className="h-9 text-xs bg-white text-zinc-900"
              />
            </div>
            <div className="sm:col-span-2 space-y-1">
              <label className="text-[11px] font-bold text-zinc-700">Description</label>
              <Input
                value={editForm.description}
                onChange={(e) => setEditForm((p) => ({ ...p, description: e.target.value }))}
                className="h-9 text-xs bg-white text-zinc-900"
              />
            </div>
          </div>

          <div className="flex gap-2 pt-2">
            <Button
              className="rounded-xl bg-emerald-600 hover:bg-emerald-700 text-xs font-bold h-9 text-white"
              onClick={() => updateSpecsMutation.mutate(editForm)}
              disabled={updateSpecsMutation.isPending}
            >
              <Save className="size-3.5 mr-1.5" />
              {updateSpecsMutation.isPending ? "Saving..." : "Save Service Changes"}
            </Button>
            <Button
              variant="outline"
              className="rounded-xl border-zinc-200 bg-white text-zinc-900 text-xs font-bold h-9 hover:bg-zinc-50"
              onClick={() => setIsEditingSpecs(false)}
            >
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
          <TabsList className="flex flex-wrap h-auto gap-1 bg-zinc-100 p-1 rounded-xl">
            <TabsTrigger value="overview" className="text-xs font-bold rounded-lg data-[state=active]:bg-white data-[state=active]:text-zinc-900">
              <Activity className="size-3.5 mr-1.5" /> Funnel &amp; Geo Diagram
            </TabsTrigger>
            <TabsTrigger value="partners" className="text-xs font-bold rounded-lg data-[state=active]:bg-white data-[state=active]:text-zinc-900">
              <Building2 className="size-3.5 mr-1.5" /> Partner Rate Cards ({offeringPartners.length})
            </TabsTrigger>
            <TabsTrigger value="revenue" className="text-xs font-bold rounded-lg data-[state=active]:bg-white data-[state=active]:text-zinc-900">
              <BarChart3 className="size-3.5 mr-1.5" /> Revenue Split
            </TabsTrigger>
            <TabsTrigger value="riders" className="text-xs font-bold rounded-lg data-[state=active]:bg-white data-[state=active]:text-zinc-900">
              <Bike className="size-3.5 mr-1.5" /> Fleet ({service.assignedRiders.length})
            </TabsTrigger>
            <TabsTrigger value="orders" className="text-xs font-bold rounded-lg data-[state=active]:bg-white data-[state=active]:text-zinc-900">
              <Package className="size-3.5 mr-1.5" /> Orders ({service.recentOrders.length})
            </TabsTrigger>
            <TabsTrigger value="specs" className="text-xs font-bold rounded-lg data-[state=active]:bg-white data-[state=active]:text-zinc-900">
              <Settings className="size-3.5 mr-1.5" /> Specs &amp; Sync Audit
            </TabsTrigger>
          </TabsList>

          {/* TAB 1: EXECUTION FUNNEL DIAGRAM + CITY HEATMAP */}
          <TabsContent value="overview" className="space-y-4">
            <div className="rounded-2xl border border-zinc-200 bg-white p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-black uppercase tracking-wider text-zinc-900">
                  Service Order Lifecycle &amp; Stage Funnel
                </h4>
                <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[10px] font-black text-emerald-800">
                  Live Execution Tracking
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 tabular-nums">
                <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-3">
                  <p className="text-[11px] font-bold text-zinc-600">1. Placed</p>
                  <p className="text-xl font-black text-zinc-900 mt-1">{funnel.placed}</p>
                </div>
                <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-3">
                  <p className="text-[11px] font-bold text-zinc-600">2. Picked Up</p>
                  <p className="text-xl font-black text-zinc-900 mt-1">{funnel.pickedUp}</p>
                </div>
                <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-3">
                  <p className="text-[11px] font-bold text-zinc-600">3. In Process / Ready</p>
                  <p className="text-xl font-black text-zinc-900 mt-1">{funnel.processing}</p>
                </div>
                <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-3">
                  <p className="text-[11px] font-bold text-emerald-900">4. Delivered</p>
                  <p className="text-xl font-black text-emerald-900 mt-1">{funnel.delivered}</p>
                </div>
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-3">
                  <p className="text-[11px] font-bold text-rose-900">Cancelled</p>
                  <p className="text-xl font-black text-rose-900 mt-1">{funnel.cancelled}</p>
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-zinc-200 bg-white p-5 space-y-3">
              <h4 className="text-xs font-black uppercase tracking-wider text-zinc-900 flex items-center gap-1.5">
                <MapPin className="size-3.5 text-emerald-700" /> City-Wise Service Demand (Real Orders)
              </h4>
              {(service.areaStats || []).length > 0 ? (
                <div className="grid sm:grid-cols-3 gap-2.5 tabular-nums">
                  {(service.areaStats || []).map((a) => (
                    <div key={a.city} className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3 flex items-center justify-between">
                      <div>
                        <p className="text-xs font-black text-zinc-900">{a.city}</p>
                        <p className="text-[11px] text-zinc-600 font-semibold">{a.totalOrders} orders ({a.completedOrders} delivered)</p>
                      </div>
                      <p className="text-xs font-black text-emerald-700">₹{a.grossRevenue.toLocaleString("en-IN")}</p>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-zinc-500">No city demand recorded for this service yet.</p>
              )}
            </div>
          </TabsContent>

          {/* TAB 2: INLINE PARTNER RATE CARDS MANAGEMENT */}
          <TabsContent value="partners" className="space-y-4">
            <div className="rounded-2xl border border-zinc-200 bg-white overflow-hidden">
              <div className="px-4 py-3 border-b border-zinc-100 flex items-center justify-between gap-2 flex-wrap">
                <h4 className="text-xs font-black uppercase tracking-wider text-zinc-900">
                  Stores Listing This Service ({offeringPartners.length})
                </h4>
                {onSync && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => onSync(false)}
                    className="h-7 rounded-lg border-emerald-300 bg-emerald-50 text-[11px] font-bold text-emerald-900 hover:bg-emerald-100"
                  >
                    <Zap className="size-3 mr-1" /> Push to Missing Stores
                  </Button>
                )}
              </div>

              {offeringPartners.length > 0 ? (
                <div className="divide-y divide-zinc-100 tabular-nums">
                  {offeringPartners.map((op) => (
                    <div key={op.partnerId} className="p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs hover:bg-zinc-50">
                      <div>
                        <p className="font-bold text-zinc-900 flex items-center gap-2">
                          <span>{op.partnerName}</span>
                          <StatusPill value={op.status} />
                        </p>
                        <p className="text-[11px] text-zinc-500 font-medium mt-0.5">
                          {op.city} · SLA: {op.turnaroundHours}h · {op.ordersCount} orders · ₹{op.revenue.toLocaleString("en-IN")} rev
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-black text-zinc-900 mr-2">
                          ₹{op.price}
                          {op.basePrice > 0 && (
                            <span className="text-[10px] font-semibold text-zinc-500"> (Base ₹{op.basePrice})</span>
                          )}
                        </span>
                        {op.id && (
                          <>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setEditingStoreRate(op)}
                              className="h-7 rounded-lg border-zinc-200 bg-white text-[11px] font-bold text-zinc-900"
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
                              className="h-7 rounded-lg border-zinc-200 bg-white text-[11px] font-bold text-zinc-900"
                            >
                              {op.enabled ? "Pause" : "Enable"}
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => partnerRemoveMutation.mutate(op.id!)}
                              className="h-7 rounded-lg border-rose-200 bg-rose-50 text-[11px] font-bold text-rose-800 hover:bg-rose-100"
                            >
                              <Trash2 className="size-3" />
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="p-8 text-center text-xs text-zinc-500">
                  No partner store currently offers this service. Click <strong>Sync Stores</strong> to push this item to partner rate cards.
                </div>
              )}
            </div>
          </TabsContent>

          {/* TAB 3: REVENUE SPLIT */}
          <TabsContent value="revenue" className="space-y-4">
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4 flex items-center justify-between tabular-nums">
              <div>
                <p className="text-[11px] font-bold text-emerald-900 uppercase">Gross Revenue Generated</p>
                <p className="text-2xl font-black text-zinc-900 mt-1">₹{service.financials.grossRevenue.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</p>
              </div>
              <span className="rounded-full bg-white border border-emerald-300 text-emerald-900 text-xs font-black px-3 py-1">
                {service.financials.completedOrders} Delivered
              </span>
            </div>

            <div className="grid sm:grid-cols-3 gap-3 tabular-nums">
              <div className="rounded-2xl border border-zinc-200 bg-white p-4">
                <p className="text-[10px] font-bold text-zinc-500 uppercase">Platform Commission (18%)</p>
                <p className="text-base font-black text-zinc-900 mt-1">₹{service.financials.platformCommission.toFixed(2)}</p>
              </div>
              <div className="rounded-2xl border border-zinc-200 bg-white p-4">
                <p className="text-[10px] font-bold text-zinc-500 uppercase">Partner Net Share (70%)</p>
                <p className="text-base font-black text-zinc-900 mt-1">₹{service.financials.partnerEarnings.toFixed(2)}</p>
              </div>
              <div className="rounded-2xl border border-zinc-200 bg-white p-4">
                <p className="text-[10px] font-bold text-zinc-500 uppercase">Rider Fleet Share (12%)</p>
                <p className="text-base font-black text-zinc-900 mt-1">₹{service.financials.riderEarnings.toFixed(2)}</p>
              </div>
            </div>
          </TabsContent>

          {/* TAB 4: RIDERS */}
          <TabsContent value="riders" className="space-y-4">
            <div className="rounded-2xl border border-zinc-200 bg-white overflow-hidden divide-y divide-zinc-100">
              {service.assignedRiders.map((r: ServiceRider) => (
                <div key={r.name} className="p-3.5 flex items-center justify-between text-xs hover:bg-zinc-50">
                  <div className="flex items-center gap-3">
                    <div className="flex size-9 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-800 font-black text-xs">
                      {r.name.slice(0, 2).toUpperCase()}
                    </div>
                    <div>
                      <p className="font-bold text-zinc-900">{r.name}</p>
                      <p className="font-mono text-[10px] text-zinc-500 font-semibold">{r.vehicle} · {r.plate}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 tabular-nums">
                    <div className="text-right">
                      <p className="font-bold text-zinc-900">{r.tripsForThisService} deliveries</p>
                      <p className="text-[10px] text-emerald-700 font-bold">₹{r.earningsForThisService.toFixed(0)} earned</p>
                    </div>
                    <StatusPill value={r.liveState} />
                    {r.phone && (
                      <a
                        href={`tel:${r.phone}`}
                        className="flex size-8 items-center justify-center rounded-xl border border-zinc-200 bg-white text-zinc-900 hover:bg-zinc-50"
                      >
                        <Phone className="size-3.5" />
                      </a>
                    )}
                  </div>
                </div>
              ))}
              {service.assignedRiders.length === 0 && (
                <div className="p-8 text-center text-xs text-zinc-500">No deliveries dispatched for this service yet.</div>
              )}
            </div>
          </TabsContent>

          {/* TAB 5: RECENT ORDERS */}
          <TabsContent value="orders" className="space-y-4">
            <div className="rounded-2xl border border-zinc-200 bg-white overflow-hidden divide-y divide-zinc-100 tabular-nums">
              {service.recentOrders.map((o) => (
                <div key={o.id} className="p-3.5 flex items-center justify-between text-xs hover:bg-zinc-50">
                  <div>
                    <p className="font-bold text-zinc-900">
                      {o.code} · <span className="text-zinc-600 font-semibold">{o.customer}</span>
                    </p>
                    <p className="text-[11px] text-zinc-500 mt-0.5">
                      Hub: {o.partner} · Captain: {o.rider}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-black text-zinc-900">₹{o.amount}</p>
                    <span className="text-[10px] font-bold text-emerald-700 capitalize">{o.status}</span>
                  </div>
                </div>
              ))}
              {service.recentOrders.length === 0 && (
                <div className="p-8 text-center text-xs text-zinc-500">No orders placed for this service yet.</div>
              )}
            </div>
          </TabsContent>

          {/* TAB 6: SPECS & CASCADE AUDIT */}
          <TabsContent value="specs" className="space-y-4">
            <div className="rounded-2xl border border-zinc-200 bg-white p-4 space-y-1">
              <h4 className="text-xs font-black uppercase tracking-wider text-zinc-900 mb-2">
                Service Specifications &amp; Sync Verification
              </h4>
              <DetailRow label="Service Identifier" value={<span className="font-mono text-zinc-900">{service.id}</span>} />
              <DetailRow label="Category" value={service.category} />
              <DetailRow
                label="Store Pricing"
                value={
                  <span className="font-bold text-zinc-900">
                    {service.priceSpread && service.priceSpread.min > 0
                      ? `₹${service.priceSpread.min}–₹${service.priceSpread.max} / ${service.unit} (Partner-Set)`
                      : `Partner-Defined / ${service.unit}`}
                  </span>
                }
              />
              <DetailRow label="Turnaround SLA" value={service.sla} />
              <DetailRow label="Minimum Quantity" value={String(service.minQuantity || 1)} />
              <DetailRow label="Express Add-On" value={service.expressAvailable ? "Supported" : "Disabled"} />
              <DetailRow label="Description" value={service.description || "Standard garment care."} />
              <DetailRow
                label="Global Catalog Sync"
                value={
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-800">
                    <CheckCircle2 className="size-3.5 text-emerald-600" />
                    Admin DB · {service.status === "Active" ? "Public Catalog Live" : "Paused"} · {service.partnerStoresCount} Partner Menus
                  </span>
                }
              />
            </div>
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


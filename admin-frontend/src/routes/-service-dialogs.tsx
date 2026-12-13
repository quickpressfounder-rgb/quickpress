import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Building2, Plus, Store, Tag, Trash2, Zap } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/shared/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/shared/ui/dialog";
import { Input } from "@/shared/ui/input";
import { Label } from "@/shared/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/ui/select";
import { StatusPill } from "../components/AdminUI";
import {
  createCategory,
  createService,
  deleteService,
  updateCategory,
  updateService,
  type CategoryIntelligence,
  type PartnerServiceRow,
  type ServiceCategory,
  type ServiceIntelligence,
} from "../api/services";

const UNIT_OPTIONS = [
  { value: "kg", label: "per kg (Weight)" },
  { value: "pc", label: "per piece (Garment)" },
  { value: "pair", label: "per pair (Footwear)" },
  { value: "set", label: "per set (Suit / Combo)" },
  { value: "panel", label: "per panel (Curtain)" },
  { value: "bag", label: "per bag (Bulk)" },
  { value: "sqft", label: "per sq.ft (Carpet)" },
];

export function EditPartnerRateDialog({
  item,
  onClose,
  onSave,
  isSaving,
}: {
  item: {
    partnerName: string;
    name: string;
    price: number;
    turnaroundHours: number;
  };
  onClose: () => void;
  onSave: (price: number, turnaroundHours: number) => void;
  isSaving: boolean;
}) {
  const [price, setPrice] = useState(String(item.price));
  const [turnaroundHours, setTurnaroundHours] = useState(String(item.turnaroundHours));

  useEffect(() => {
    setPrice(String(item.price));
    setTurnaroundHours(String(item.turnaroundHours));
  }, [item]);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md bg-white text-zinc-900 border-zinc-200">
        <DialogHeader>
          <DialogTitle className="text-sm font-black text-zinc-900">Edit Store Service Pricing</DialogTitle>
          <DialogDescription className="text-xs text-zinc-500">
            Adjust custom rate card for <strong>{item.partnerName}</strong> on <strong>{item.name}</strong>.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2 text-xs">
          <div>
            <Label className="text-xs font-bold text-zinc-800">Price (₹)</Label>
            <Input
              type="number"
              min="1"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              className="mt-1 rounded-xl border-zinc-200 bg-white text-zinc-900"
            />
          </div>

          <div>
            <Label className="text-xs font-bold text-zinc-800">Turnaround SLA (Hours)</Label>
            <Input
              type="number"
              min="1"
              value={turnaroundHours}
              onChange={(e) => setTurnaroundHours(e.target.value)}
              className="mt-1 rounded-xl border-zinc-200 bg-white text-zinc-900"
            />
          </div>
        </div>

        <DialogFooter className="gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={onClose}
            className="rounded-xl border-zinc-200 bg-white text-xs font-bold text-zinc-900 hover:bg-zinc-50"
          >
            Cancel
          </Button>
          <Button
            size="sm"
            disabled={isSaving || !price}
            className="rounded-xl bg-emerald-600 text-xs font-bold text-white hover:bg-emerald-700"
            onClick={() => onSave(parseFloat(price) || item.price, parseInt(turnaroundHours, 10) || item.turnaroundHours)}
          >
            {isSaving ? "Saving..." : "Update Rate"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function PartnerAdoptionModal({
  service,
  allPartners,
  onClose,
  onSync,
}: {
  service: ServiceIntelligence | null;
  allPartners: any[];
  onClose: () => void;
  onSync?: (override: boolean) => void;
}) {
  if (!service) return null;

  const offeringList = service.offeringPartners || [];
  const offeringMap = new Map(offeringList.map((op) => [op.partnerId, op]));

  const stores = (allPartners || []).map((p) => {
    const pid = String(p.id || p._id || p.partnerId || "");
    const match = offeringMap.get(pid);
    return {
      partnerId: pid,
      businessName: p.businessName || p.name || match?.partnerName || "Partner Hub",
      city: p.city || match?.city || "—",
      offered: Boolean(match),
      price: match ? match.price : service.basePrice,
      turnaround: match ? `${match.turnaroundHours} hrs` : service.sla,
      orders: match ? match.ordersCount : 0,
      revenue: match ? match.revenue : 0,
      enabled: match ? match.enabled : false,
    };
  });

  const adoptedCount = stores.filter((s) => s.offered).length;

  return (
    <Dialog open={Boolean(service)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl bg-white text-zinc-900 border-zinc-200 max-h-[85vh] flex flex-col">
        <DialogHeader>
          <div className="flex items-center justify-between gap-2">
            <div>
              <DialogTitle className="text-base font-black text-zinc-900 flex items-center gap-2">
                <Store className="size-4 text-emerald-700" />
                <span>Partner Store Adoption — {service.name}</span>
              </DialogTitle>
              <DialogDescription className="text-xs text-zinc-500 mt-1">
                {adoptedCount} of {stores.length} registered stores currently offer this service (Master Base: ₹{service.basePrice}).
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto pr-1 space-y-2 py-2">
          {stores.map((s) => (
            <div
              key={s.partnerId}
              className="rounded-xl border border-zinc-200 bg-white p-3 flex items-center justify-between gap-3 text-xs hover:bg-zinc-50 transition-colors"
            >
              <div className="flex items-center gap-3">
                <div className="flex size-9 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-800 font-black text-xs">
                  {s.businessName.slice(0, 2).toUpperCase()}
                </div>
                <div>
                  <p className="font-bold text-zinc-900 flex items-center gap-1.5">
                    <span>{s.businessName}</span>
                    {s.offered ? (
                      <span className="rounded-full border border-emerald-200 bg-emerald-50 text-emerald-800 text-[10px] font-black px-2 py-0.5">
                        Adopted
                      </span>
                    ) : (
                      <span className="rounded-full border border-zinc-200 bg-zinc-100 text-zinc-700 text-[10px] font-bold px-2 py-0.5">
                        Not Listed
                      </span>
                    )}
                  </p>
                  <p className="text-[11px] text-zinc-500 font-medium">
                    {s.city} · SLA: {s.turnaround} · {s.orders} orders
                  </p>
                </div>
              </div>

              <div className="text-right tabular-nums">
                {s.offered ? (
                  <>
                    <p className="font-black text-zinc-900 text-xs">₹{s.price.toFixed(2)}</p>
                    <p className="text-[10px] text-emerald-700 font-bold">₹{s.revenue.toFixed(0)} rev</p>
                  </>
                ) : (
                  <p className="text-[11px] text-zinc-400 font-semibold">Pending opt-in</p>
                )}
              </div>
            </div>
          ))}
          {stores.length === 0 && (
            <div className="py-10 text-center text-xs text-zinc-500">No partner hubs registered yet.</div>
          )}
        </div>

        <DialogFooter className="border-t border-zinc-100 pt-3 flex items-center justify-between gap-2 sm:justify-between">
          <Button
            variant="outline"
            size="sm"
            onClick={onClose}
            className="rounded-xl border-zinc-200 bg-white text-xs font-bold text-zinc-900 hover:bg-zinc-50"
          >
            Close
          </Button>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => onSync?.(false)}
              className="rounded-xl border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100 text-xs font-bold"
            >
              <Zap className="size-3.5 mr-1 text-emerald-700" />
              Push to Missing Stores
            </Button>
            <Button
              size="sm"
              onClick={() => onSync?.(true)}
              className="rounded-xl bg-emerald-600 text-white hover:bg-emerald-700 text-xs font-bold"
            >
              Sync Base Rate (₹{service.basePrice}) to All
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function DeleteCascadeConfirmDialog({
  service,
  onClose,
  onDeleted,
}: {
  service: ServiceIntelligence | null;
  onClose: () => void;
  onDeleted?: () => void;
}) {
  const queryClient = useQueryClient();
  const deleteMutation = useMutation({
    mutationFn: async () => {
      if (!service) throw new Error("No service selected");
      return deleteService(service.id);
    },
    onSuccess: (res) => {
      toast.success(
        `Deleted "${service?.name}" everywhere (${res.deletedPartnerServices || 0} store rates removed).`
      );
      queryClient.invalidateQueries({ queryKey: ["admin", "services"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "service-categories"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "partner-services"] });
      onClose();
      onDeleted?.();
    },
    onError: () => {
      toast.error("Failed to cascade delete service.");
    },
  });

  if (!service) return null;

  return (
    <Dialog open={Boolean(service)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md bg-white text-zinc-900 border-zinc-200">
        <DialogHeader>
          <DialogTitle className="text-sm font-black text-rose-800 flex items-center gap-2">
            <AlertTriangle className="size-4 text-rose-600" />
            <span>Delete Service Everywhere?</span>
          </DialogTitle>
          <DialogDescription className="text-xs text-zinc-600 mt-1">
            Confirm permanent removal of <strong>{service.name}</strong> across the entire QuickPress marketplace.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2 rounded-xl border border-rose-200 bg-rose-50/70 p-3.5 text-xs text-zinc-900">
          <p className="font-bold">Cascade Impact Summary:</p>
          <ul className="space-y-1 text-[11px] text-zinc-700 list-disc pl-4">
            <li>Removes master entry from <strong>Admin Services Catalog</strong> &amp; tombstones ID</li>
            <li>Hides immediately from <strong>Partner Registration &amp; Quick Add</strong></li>
            <li>
              Removes <strong>{service.partnerStoresCount} active Partner Store rate card(s)</strong> &amp; recalculates store menus
            </li>
            <li>Busts Customer Storefront cache so users never see dead SKUs</li>
          </ul>
        </div>

        <DialogFooter className="gap-2 pt-2">
          <Button
            variant="outline"
            size="sm"
            onClick={onClose}
            className="rounded-xl border-zinc-200 bg-white text-xs font-bold text-zinc-900 hover:bg-zinc-50"
          >
            Cancel
          </Button>
          <Button
            size="sm"
            disabled={deleteMutation.isPending}
            onClick={() => deleteMutation.mutate()}
            className="rounded-xl border border-rose-300 bg-rose-600 text-xs font-bold text-white hover:bg-rose-700"
          >
            <Trash2 className="size-3.5 mr-1" />
            {deleteMutation.isPending ? "Deleting Everywhere..." : "Delete Everywhere"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function EditServiceDialog({
  service,
  categories,
  onClose,
}: {
  service: ServiceIntelligence | null;
  categories: ServiceCategory[];
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [price, setPrice] = useState("");
  const [expressPrice, setExpressPrice] = useState("");
  const [unit, setUnit] = useState("pc");
  const [turnaroundHours, setTurnaroundHours] = useState(24);
  const [minQuantity, setMinQuantity] = useState(1);
  const [description, setDescription] = useState("");
  const [image, setImage] = useState("");
  const [status, setStatus] = useState("Active");
  const [expressAvailable, setExpressAvailable] = useState(false);
  const [popular, setPopular] = useState(false);
  const [syncToPartners, setSyncToPartners] = useState(false);

  useEffect(() => {
    if (!service) return;
    setName(service.name || "");
    setCategoryId(service.categoryId || categories[0]?.id || "c1");
    setPrice(String(service.basePrice ?? 0));
    setExpressPrice(String(service.expressPrice ?? Math.round((service.basePrice || 0) * 1.4)));
    setUnit(service.unit || "pc");
    setTurnaroundHours(service.turnaroundHours || parseInt(String(service.sla || "24").replace(/\D/g, ""), 10) || 24);
    setMinQuantity(service.minQuantity || 1);
    setDescription(service.description || "");
    setImage(service.image || "");
    setStatus(service.status || "Active");
    setExpressAvailable(Boolean(service.expressAvailable));
    setPopular(Boolean(service.popular));
    setSyncToPartners(false);
  }, [service, categories]);

  const updateMutation = useMutation({
    mutationFn: () => {
      if (!service) throw new Error("No service selected");
      const matchedCat = categories.find((c) => c.id === categoryId);
      return updateService(service.id, {
        name,
        categoryId,
        category: matchedCat?.name || service.category,
        price: parseFloat(price) || 0,
        ...(expressAvailable && expressPrice ? { expressPrice: parseFloat(expressPrice) || 0 } : {}),
        unit,
        turnaroundHours: Number(turnaroundHours),
        minQuantity: Number(minQuantity) || 1,
        description,
        image,
        status,
        expressAvailable,
        popular,
        syncToPartners,
      });
    },
    onSuccess: () => {
      toast.success("Master service updated & caches synced!");
      onClose();
      queryClient.invalidateQueries({ queryKey: ["admin", "services"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "service-categories"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "partner-services"] });
    },
    onError: () => {
      toast.error("Failed to update master service.");
    },
  });

  if (!service) return null;

  return (
    <Dialog open={Boolean(service)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-lg bg-white text-zinc-900 border-zinc-200">
        <DialogHeader>
          <DialogTitle className="text-base font-black text-zinc-900">Edit Master Service</DialogTitle>
          <DialogDescription className="text-xs text-zinc-500">
            Updates Admin DB, Partner Onboarding catalog, and Customer cache immediately.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-2 text-xs">
          <div className="space-y-1">
            <Label className="text-xs font-bold text-zinc-800">Service Name</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} className="h-9 text-xs bg-white text-zinc-900" />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs font-bold text-zinc-800">Category</Label>
              <Select value={categoryId} onValueChange={setCategoryId}>
                <SelectTrigger className="h-9 text-xs bg-white text-zinc-900">
                  <SelectValue placeholder="Select Category" />
                </SelectTrigger>
                <SelectContent>
                  {categories.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <Label className="text-xs font-bold text-zinc-800">Base Price (₹)</Label>
              <Input type="number" value={price} onChange={(e) => setPrice(e.target.value)} className="h-9 text-xs bg-white text-zinc-900" />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1">
              <Label className="text-xs font-bold text-zinc-800">Unit</Label>
              <Select value={unit} onValueChange={setUnit}>
                <SelectTrigger className="h-9 text-xs bg-white text-zinc-900">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {UNIT_OPTIONS.map((u) => (
                    <SelectItem key={u.value} value={u.value}>
                      {u.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <Label className="text-xs font-bold text-zinc-800">Turnaround SLA</Label>
              <Select value={String(turnaroundHours)} onValueChange={(v) => setTurnaroundHours(Number(v))}>
                <SelectTrigger className="h-9 text-xs bg-white text-zinc-900">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="12">12 Hours</SelectItem>
                  <SelectItem value="24">24 Hours</SelectItem>
                  <SelectItem value="36">36 Hours</SelectItem>
                  <SelectItem value="48">48 Hours</SelectItem>
                  <SelectItem value="72">72 Hours</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <Label className="text-xs font-bold text-zinc-800">Min Qty</Label>
              <Input
                type="number"
                min={1}
                value={minQuantity}
                onChange={(e) => setMinQuantity(Number(e.target.value) || 1)}
                className="h-9 text-xs bg-white text-zinc-900"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs font-bold text-zinc-800">Status</Label>
              <Select value={status} onValueChange={setStatus}>
                <SelectTrigger className="h-9 text-xs bg-white text-zinc-900">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Active">Active (Live Everywhere)</SelectItem>
                  <SelectItem value="Inactive">Inactive (Paused &amp; Hidden)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <Label className="text-xs font-bold text-zinc-800">Flags</Label>
              <div className="flex items-center gap-4 pt-2">
                <label className="flex items-center gap-1.5 text-xs font-bold text-zinc-900 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={expressAvailable}
                    onChange={(e) => setExpressAvailable(e.target.checked)}
                    className="rounded border-zinc-300 text-emerald-600 focus:ring-emerald-500"
                  />
                  <span>Express</span>
                </label>
                <label className="flex items-center gap-1.5 text-xs font-bold text-zinc-900 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={popular}
                    onChange={(e) => setPopular(e.target.checked)}
                    className="rounded border-zinc-300 text-emerald-600 focus:ring-emerald-500"
                  />
                  <span>Popular</span>
                </label>
              </div>
            </div>
          </div>

          {expressAvailable && (
            <div className="space-y-1">
              <Label className="text-xs font-bold text-zinc-800">Express Price (₹)</Label>
              <Input
                type="number"
                value={expressPrice}
                onChange={(e) => setExpressPrice(e.target.value)}
                className="h-9 text-xs bg-white text-zinc-900"
              />
            </div>
          )}

          <div className="space-y-1">
            <Label className="text-xs font-bold text-zinc-800">Thumbnail Image URL</Label>
            <Input value={image} onChange={(e) => setImage(e.target.value)} placeholder="/images/services/..." className="h-9 text-xs bg-white text-zinc-900" />
          </div>

          <div className="space-y-1">
            <Label className="text-xs font-bold text-zinc-800">Description</Label>
            <Input value={description} onChange={(e) => setDescription(e.target.value)} className="h-9 text-xs bg-white text-zinc-900" />
          </div>

          <label className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 cursor-pointer">
            <input
              type="checkbox"
              checked={syncToPartners}
              onChange={(e) => setSyncToPartners(e.target.checked)}
              className="mt-0.5 rounded border-emerald-400 text-emerald-600 focus:ring-emerald-500"
            />
            <div>
              <p className="text-xs font-black text-zinc-900">Push Updated Base Price to All Partner Rate Cards</p>
              <p className="text-[10px] text-zinc-600 font-medium">
                Overrides existing partner store pricing with this new base price &amp; adds missing stores.
              </p>
            </div>
          </label>
        </div>

        <DialogFooter className="pt-2">
          <Button
            variant="outline"
            size="sm"
            onClick={onClose}
            className="rounded-xl border-zinc-200 bg-white text-xs font-bold text-zinc-900 hover:bg-zinc-50"
          >
            Cancel
          </Button>
          <Button
            size="sm"
            onClick={() => updateMutation.mutate()}
            disabled={!name || updateMutation.isPending}
            className="rounded-xl bg-emerald-600 hover:bg-emerald-700 text-xs font-bold text-white"
          >
            {updateMutation.isPending ? "Saving..." : "Save Changes"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function CreateServiceDialog({ categories }: { categories: ServiceCategory[] }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [categoryId, setCategoryId] = useState(categories[0]?.id || "c1");
  const [price, setPrice] = useState("");
  const [expressPrice, setExpressPrice] = useState("");
  const [unit, setUnit] = useState("pc");
  const [turnaroundHours, setTurnaroundHours] = useState(24);
  const [description, setDescription] = useState("");
  const [image, setImage] = useState("");
  const [expressAvailable, setExpressAvailable] = useState(false);
  const [popular, setPopular] = useState(false);
  const [syncToPartners, setSyncToPartners] = useState(true);

  useEffect(() => {
    const firstCat = categories[0];
    if (firstCat && !categoryId) {
      setCategoryId(firstCat.id);
    }
  }, [categories, categoryId]);

  const createMutation = useMutation({
    mutationFn: () => {
      const cat = categories.find((c) => c.id === categoryId);
      return createService({
        name,
        categoryId: categoryId || "c1",
        category: cat?.name || "Wash & Fold",
        price: parseFloat(price) || 0,
        ...(expressAvailable && expressPrice ? { expressPrice: parseFloat(expressPrice) } : {}),
        unit,
        turnaroundHours: Number(turnaroundHours),
        description,
        image,
        icon: "Layers",
        expressAvailable,
        popular,
        syncToPartners,
      });
    },
    onSuccess: () => {
      toast.success(
        syncToPartners
          ? "Master service added & synced to partner rate cards + onboarding feed!"
          : "Master service published to Admin & Partner Onboarding catalog!"
      );
      setOpen(false);
      setName("");
      setPrice("");
      setExpressPrice("");
      setDescription("");
      setImage("");
      queryClient.invalidateQueries({ queryKey: ["admin", "services"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "service-categories"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "partner-services"] });
    },
    onError: () => {
      toast.error("Failed to create master service.");
    },
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" className="h-8 rounded-xl bg-emerald-600 px-3 text-xs font-bold text-white hover:bg-emerald-700 shadow-xs">
          <Plus className="size-3.5 mr-1" />
          <span>Add Service</span>
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md bg-white text-zinc-900 border-zinc-200">
        <DialogHeader>
          <DialogTitle className="text-base font-black text-zinc-900">Add Master Platform Service</DialogTitle>
          <DialogDescription className="text-xs text-zinc-500">
            Appears immediately in Partner Registration, Quick Add Catalog, and Store Rate Cards.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-2 text-xs">
          <div className="space-y-1">
            <Label className="text-xs font-bold text-zinc-800">Service Name</Label>
            <Input
              placeholder="e.g. Woolen Blanket Dry Cleaning"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="h-9 text-xs bg-white text-zinc-900"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs font-bold text-zinc-800">Category</Label>
              <Select value={categoryId} onValueChange={setCategoryId}>
                <SelectTrigger className="h-9 text-xs bg-white text-zinc-900">
                  <SelectValue placeholder="Select Category" />
                </SelectTrigger>
                <SelectContent>
                  {categories.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <Label className="text-xs font-bold text-zinc-800">Base Price (₹)</Label>
              <Input
                type="number"
                placeholder="79"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                className="h-9 text-xs bg-white text-zinc-900"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs font-bold text-zinc-800">Pricing Unit</Label>
              <Select value={unit} onValueChange={setUnit}>
                <SelectTrigger className="h-9 text-xs bg-white text-zinc-900">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {UNIT_OPTIONS.map((u) => (
                    <SelectItem key={u.value} value={u.value}>
                      {u.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <Label className="text-xs font-bold text-zinc-800">Turnaround SLA</Label>
              <Select value={String(turnaroundHours)} onValueChange={(v) => setTurnaroundHours(Number(v))}>
                <SelectTrigger className="h-9 text-xs bg-white text-zinc-900">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="12">12 Hours (Express)</SelectItem>
                  <SelectItem value="24">24 Hours (Next Day)</SelectItem>
                  <SelectItem value="36">36 Hours</SelectItem>
                  <SelectItem value="48">48 Hours (Standard)</SelectItem>
                  <SelectItem value="72">72 Hours (Deep Care)</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="flex items-center gap-5 pt-1">
            <label className="flex items-center gap-1.5 text-xs font-bold text-zinc-900 cursor-pointer">
              <input
                type="checkbox"
                checked={expressAvailable}
                onChange={(e) => setExpressAvailable(e.target.checked)}
                className="rounded border-zinc-300 text-emerald-600 focus:ring-emerald-500"
              />
              <span>Express Available</span>
            </label>
            <label className="flex items-center gap-1.5 text-xs font-bold text-zinc-900 cursor-pointer">
              <input
                type="checkbox"
                checked={popular}
                onChange={(e) => setPopular(e.target.checked)}
                className="rounded border-zinc-300 text-emerald-600 focus:ring-emerald-500"
              />
              <span>Popular Tag</span>
            </label>
          </div>

          {expressAvailable && (
            <div className="space-y-1">
              <Label className="text-xs font-bold text-zinc-800">Express Price (₹)</Label>
              <Input
                type="number"
                placeholder="119"
                value={expressPrice}
                onChange={(e) => setExpressPrice(e.target.value)}
                className="h-9 text-xs bg-white text-zinc-900"
              />
            </div>
          )}

          <div className="space-y-1">
            <Label className="text-xs font-bold text-zinc-800">Item Image URL</Label>
            <Input
              placeholder="/images/services/wash-fold.jpg"
              value={image}
              onChange={(e) => setImage(e.target.value)}
              className="h-9 text-xs bg-white text-zinc-900"
            />
          </div>

          <div className="space-y-1">
            <Label className="text-xs font-bold text-zinc-800">Description</Label>
            <Input
              placeholder="Short summary of garment care..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="h-9 text-xs bg-white text-zinc-900"
            />
          </div>

          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={syncToPartners}
                onChange={(e) => setSyncToPartners(e.target.checked)}
                className="mt-0.5 rounded border-emerald-400 text-emerald-600 focus:ring-emerald-500"
              />
              <div>
                <p className="text-xs font-black text-zinc-900 flex items-center gap-1.5">
                  <Zap className="size-3.5 text-emerald-700" />
                  <span>Automatically Sync to Existing Partner Stores</span>
                </p>
                <p className="text-[10px] text-zinc-600 font-medium">
                  Enables this service across active partner store rate cards while keeping Partner Registration live.
                </p>
              </div>
            </label>
          </div>
        </div>

        <DialogFooter className="pt-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setOpen(false)}
            className="rounded-xl border-zinc-200 bg-white text-xs font-bold text-zinc-900 hover:bg-zinc-50"
          >
            Cancel
          </Button>
          <Button
            size="sm"
            onClick={() => createMutation.mutate()}
            disabled={!name || createMutation.isPending}
            className="rounded-xl bg-emerald-600 hover:bg-emerald-700 text-xs font-bold text-white"
          >
            {createMutation.isPending ? "Adding & Syncing..." : "Add to Catalog"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function CreateOrEditCategoryDialog({
  editingCategory,
  onCloseEdit,
}: {
  editingCategory?: CategoryIntelligence | null;
  onCloseEdit?: () => void;
}) {
  const queryClient = useQueryClient();
  const [openCreate, setOpenCreate] = useState(false);
  const isEditing = Boolean(editingCategory);
  const isOpen = isEditing || openCreate;

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [icon, setIcon] = useState("washing-machine");
  const [status, setStatus] = useState<"Active" | "Inactive">("Active");

  useEffect(() => {
    if (editingCategory) {
      setName(editingCategory.name || "");
      setDescription(editingCategory.description || "");
      setIcon(editingCategory.icon || "layers");
      setStatus(editingCategory.status || "Active");
    } else if (!openCreate) {
      setName("");
      setDescription("");
      setIcon("layers");
      setStatus("Active");
    }
  }, [editingCategory, openCreate]);

  const mutation = useMutation({
    mutationFn: () => {
      if (editingCategory) {
        return updateCategory(editingCategory.id, { name, description, icon, status });
      }
      return createCategory({ name, description, icon, status });
    },
    onSuccess: () => {
      toast.success(editingCategory ? "Category updated across Admin & Partner catalog!" : "New category added!");
      if (editingCategory) {
        onCloseEdit?.();
      } else {
        setOpenCreate(false);
      }
      queryClient.invalidateQueries({ queryKey: ["admin", "service-categories"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "services"] });
    },
    onError: () => {
      toast.error("Failed to save category.");
    },
  });

  const closeHandler = (v: boolean) => {
    if (!v) {
      if (editingCategory) onCloseEdit?.();
      else setOpenCreate(false);
    } else if (!editingCategory) {
      setOpenCreate(true);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={closeHandler}>
      {!isEditing && (
        <DialogTrigger asChild>
          <Button
            size="sm"
            variant="outline"
            className="h-8 rounded-xl border-zinc-200 bg-white text-xs font-bold text-zinc-900 hover:bg-zinc-50"
          >
            <Tag className="size-3.5 mr-1 text-emerald-700" />
            <span>New Category</span>
          </Button>
        </DialogTrigger>
      )}
      <DialogContent className="sm:max-w-md bg-white text-zinc-900 border-zinc-200">
        <DialogHeader>
          <DialogTitle className="text-base font-black text-zinc-900">
            {isEditing ? "Edit Service Category" : "Create Service Category"}
          </DialogTitle>
          <DialogDescription className="text-xs text-zinc-500">
            Synced automatically to Admin Service Filter &amp; Partner Onboarding Category Tabs.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-2 text-xs">
          <div className="space-y-1">
            <Label className="text-xs font-bold text-zinc-800">Category Name</Label>
            <Input
              placeholder="e.g. Sofa & Upholstery Care"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="h-9 text-xs bg-white text-zinc-900"
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs font-bold text-zinc-800">Description</Label>
            <Input
              placeholder="Short category description..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="h-9 text-xs bg-white text-zinc-900"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs font-bold text-zinc-800">Line Icon</Label>
              <Select value={icon} onValueChange={setIcon}>
                <SelectTrigger className="h-9 text-xs bg-white text-zinc-900">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="washing-machine">Washing Machine</SelectItem>
                  <SelectItem value="shirt">Shirt / Garment</SelectItem>
                  <SelectItem value="flame">Steam Flame</SelectItem>
                  <SelectItem value="crown">Crown / Bridal</SelectItem>
                  <SelectItem value="footprints">Footwear</SelectItem>
                  <SelectItem value="panel-top">Curtains</SelectItem>
                  <SelectItem value="bed-double">Blankets &amp; Linen</SelectItem>
                  <SelectItem value="layout-grid">Carpets &amp; Rugs</SelectItem>
                  <SelectItem value="briefcase">Bags &amp; Leather</SelectItem>
                  <SelectItem value="layers">General Layers</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-bold text-zinc-800">Status</Label>
              <Select value={status} onValueChange={(v) => setStatus(v as "Active" | "Inactive")}>
                <SelectTrigger className="h-9 text-xs bg-white text-zinc-900">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Active">Active (Visible)</SelectItem>
                  <SelectItem value="Inactive">Inactive (Hidden)</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </div>

        <DialogFooter className="pt-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => closeHandler(false)}
            className="rounded-xl border-zinc-200 bg-white text-xs font-bold text-zinc-900 hover:bg-zinc-50"
          >
            Cancel
          </Button>
          <Button
            size="sm"
            onClick={() => mutation.mutate()}
            disabled={!name || mutation.isPending}
            className="rounded-xl bg-emerald-600 text-white hover:bg-emerald-700 text-xs font-bold"
          >
            {mutation.isPending ? "Saving..." : isEditing ? "Save Category" : "Create Category"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}


import { useState } from "react";
import { Building2, Calendar, CreditCard, FileText, Scale, Truck } from "lucide-react";
import { toast } from "sonner";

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
import { Textarea } from "@/shared/ui/textarea";
import {
  assignB2BOrderLogistics,
  createB2BClient,
  createB2BOrder,
  generateB2BInvoice,
  recordB2BPayment,
  recordB2BWeighIn,
  scheduleB2BTrial,
  updateB2BContract,
  type B2BClient,
  type B2BInvoice,
  type B2BOrder,
} from "../../api/b2b-admin-api";

export function ContractConfigModal({
  client,
  onClose,
  onSuccess,
}: {
  client: B2BClient;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const contract = client.contract || ({} as any);
  const [baseRate, setBaseRate] = useState<number>(contract.baseRatePerKg || 32);
  const [creditLimit, setCreditLimit] = useState<number>(contract.creditLimit || 50000);
  const [creditTerms, setCreditTerms] = useState<string>(contract.creditTerms || "NET_15_DAYS");
  const [billingCycle, setBillingCycle] = useState<string>(contract.billingCycle || "MONTHLY");
  const [autoHold, setAutoHold] = useState<boolean>(contract.autoHoldEnabled ?? true);
  const [sla, setSla] = useState<string>(client.sla || "24 Hours Express");
  const [assignedHubName, setAssignedHubName] = useState<string>(
    client.assignedHubName || "Central Commercial Hub"
  );

  const [itemized, setItemized] = useState<Record<string, number>>({
    "Single Bed Sheet": contract.itemizedRates?.["Single Bed Sheet"] ?? 20,
    "Double / King Bed Sheet": contract.itemizedRates?.["Double / King Bed Sheet"] ?? 30,
    "Pillow Cover": contract.itemizedRates?.["Pillow Cover"] ?? 7,
    "Bath Towel": contract.itemizedRates?.["Bath Towel"] ?? 12,
    "Bath Mat": contract.itemizedRates?.["Bath Mat"] ?? 15,
    "Duvet / Quilt Cover": contract.itemizedRates?.["Duvet / Quilt Cover"] ?? 45,
    "Uniform / Scrub Set": contract.itemizedRates?.["Uniform / Scrub Set"] ?? 35,
  });

  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    setSaving(true);
    try {
      await updateB2BContract(client.b2bId, {
        baseRatePerKg: Number(baseRate),
        itemizedRates: itemized,
        creditLimit: Number(creditLimit),
        creditTerms,
        billingCycle,
        autoHoldEnabled: autoHold,
        sla,
        assignedHubName,
      });
      toast.success("Contract & Rate Card updated.");
      onSuccess();
    } catch (err: any) {
      toast.error(err?.message || "Failed to update contract");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto bg-white border-[#e5e5e5]">
        <DialogHeader>
          <DialogTitle className="text-base font-semibold text-[#171717] flex items-center gap-2">
            <Building2 className="size-4 text-[#286cf0]" />
            Configure Contract: {client.businessName}
          </DialogTitle>
          <DialogDescription className="text-xs text-[#717680]">
            Account <span className="font-mono font-semibold text-[#171717]">{client.b2bId}</span> · {client.category}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="text-[11px] font-semibold text-[#171717]">Base Rate (₹ / kg)</Label>
              <Input type="number" value={baseRate} onChange={(e) => setBaseRate(Number(e.target.value))} className="h-8 mt-1 text-xs" />
            </div>
            <div>
              <Label className="text-[11px] font-semibold text-[#171717]">Turnaround SLA</Label>
              <Input value={sla} onChange={(e) => setSla(e.target.value)} className="h-8 mt-1 text-xs" />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3 bg-[#fafafa] p-3 rounded-lg border border-[#e5e5e5]">
            <div>
              <Label className="text-[11px] font-semibold text-[#171717]">Credit Limit (₹)</Label>
              <Input type="number" value={creditLimit} onChange={(e) => setCreditLimit(Number(e.target.value))} className="h-8 mt-1 text-xs bg-white" />
            </div>
            <div>
              <Label className="text-[11px] font-semibold text-[#171717]">Credit Terms</Label>
              <select
                value={creditTerms}
                onChange={(e) => setCreditTerms(e.target.value)}
                className="w-full h-8 mt-1 text-xs bg-white border border-[#d5d7da] rounded-md px-2 font-medium"
              >
                <option value="NET_7_DAYS">Net 7 Days</option>
                <option value="NET_15_DAYS">Net 15 Days</option>
                <option value="NET_30_DAYS">Net 30 Days</option>
              </select>
            </div>
            <div>
              <Label className="text-[11px] font-semibold text-[#171717]">Billing Cycle</Label>
              <select
                value={billingCycle}
                onChange={(e) => setBillingCycle(e.target.value)}
                className="w-full h-8 mt-1 text-xs bg-white border border-[#d5d7da] rounded-md px-2 font-medium"
              >
                <option value="WEEKLY">Weekly</option>
                <option value="BI_WEEKLY">Bi-Weekly</option>
                <option value="MONTHLY">Monthly</option>
              </select>
            </div>
          </div>

          <label className="flex items-center justify-between p-3 rounded-lg bg-[#fffaeb] border border-[#fedf89] cursor-pointer">
            <div>
              <span className="font-semibold text-[#171717] block">Credit Overdue Auto-Hold</span>
              <span className="text-[11px] text-[#717680]">Pause daily pickups if unpaid balance exceeds limit.</span>
            </div>
            <input type="checkbox" checked={autoHold} onChange={(e) => setAutoHold(e.target.checked)} className="size-4 accent-[#286cf0]" />
          </label>

          <div>
            <Label className="text-[11px] font-semibold text-[#171717] mb-2 block">Itemized Linen Rates (₹ / Piece)</Label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {Object.entries(itemized).map(([item, rate]) => (
                <div key={item} className="bg-[#fafafa] p-2.5 rounded-md border border-[#e5e5e5]">
                  <span className="text-[11px] font-medium text-[#171717] block truncate">{item}</span>
                  <div className="flex items-center gap-1 mt-1">
                    <span className="text-[#717680]">₹</span>
                    <Input
                      type="number"
                      value={rate}
                      onChange={(e) => setItemized({ ...itemized, [item]: Number(e.target.value) })}
                      className="h-7 text-xs bg-white"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div>
            <Label className="text-[11px] font-semibold text-[#171717]">Processing Hub</Label>
            <Input value={assignedHubName} onChange={(e) => setAssignedHubName(e.target.value)} className="h-8 mt-1 text-xs" />
          </div>
        </div>

        <DialogFooter>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 items-center rounded-md border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="inline-flex h-8 items-center rounded-md bg-[#286cf0] px-3 text-xs font-medium text-white hover:bg-[#1e5cd4] disabled:opacity-50 cursor-pointer"
          >
            {saving ? "Saving..." : "Save Contract"}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function NewClientModal({
  defaultCity,
  onClose,
  onSuccess,
}: {
  defaultCity?: string;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [form, setForm] = useState({
    businessName: "",
    category: "Hotel",
    contactName: "",
    phone: "",
    email: "",
    address: "",
    city: defaultCity || "Kasganj",
    pincode: "207123",
    gstin: "",
    pan: "",
    dailyVolume: "250 kg/day",
    frequency: "Daily 1x",
    baseRatePerKg: 32,
    creditLimit: 50000,
    creditTerms: "NET_15_DAYS",
  });
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.businessName.trim() || !form.phone.trim()) {
      toast.error("Business Name and Phone are required.");
      return;
    }
    setSaving(true);
    try {
      await createB2BClient({
        ...form,
        contract: {
          baseRatePerKg: Number(form.baseRatePerKg),
          creditLimit: Number(form.creditLimit),
          creditTerms: form.creditTerms as any,
          billingCycle: "MONTHLY",
          autoHoldEnabled: true,
          itemizedRates: {},
          addons: {},
          sla: "24 Hours Express",
        },
      });
      toast.success("Commercial client onboarded.");
      onSuccess();
    } catch (err: any) {
      toast.error(err?.message || "Failed to onboard client");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto bg-white border-[#e5e5e5]">
        <DialogHeader>
          <DialogTitle className="text-base font-semibold text-[#171717] flex items-center gap-2">
            <Building2 className="size-4 text-[#286cf0]" />
            Onboard Commercial Client
          </DialogTitle>
          <DialogDescription className="text-xs text-[#717680]">
            Create corporate contract, billing terms and base rate card.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-3.5 py-2 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="text-[11px] font-semibold text-[#171717]">Business Name *</Label>
              <Input value={form.businessName} onChange={(e) => setForm({ ...form, businessName: e.target.value })} placeholder="Hotel / Hospital Name" className="h-8 mt-1 text-xs" required />
            </div>
            <div>
              <Label className="text-[11px] font-semibold text-[#171717]">Industry</Label>
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                className="w-full h-8 mt-1 text-xs bg-white border border-[#d5d7da] rounded-md px-2 font-medium"
              >
                <option value="Hotel">Hotel & Hospitality</option>
                <option value="Hospital">Hospital & Healthcare</option>
                <option value="Hostel">Hostel & Student PG</option>
                <option value="Restaurant">Restaurant & Banquet</option>
                <option value="Salon">Salon & Wellness Spa</option>
                <option value="Corporate">Corporate Office</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="text-[11px] font-semibold text-[#171717]">Contact Name</Label>
              <Input value={form.contactName} onChange={(e) => setForm({ ...form, contactName: e.target.value })} placeholder="SPOC / Manager" className="h-8 mt-1 text-xs" />
            </div>
            <div>
              <Label className="text-[11px] font-semibold text-[#171717]">Phone *</Label>
              <Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="+91 98765 43210" className="h-8 mt-1 text-xs" required />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="text-[11px] font-semibold text-[#171717]">Corporate Email</Label>
              <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="accounts@company.com" className="h-8 mt-1 text-xs" />
            </div>
            <div>
              <Label className="text-[11px] font-semibold text-[#171717]">GSTIN</Label>
              <Input value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })} placeholder="09AAACG1234F1Z8" className="h-8 mt-1 text-xs font-mono uppercase" />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <Label className="text-[11px] font-semibold text-[#171717]">Receiving Address</Label>
              <Input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} placeholder="Loading bay / gate address" className="h-8 mt-1 text-xs" />
            </div>
            <div>
              <Label className="text-[11px] font-semibold text-[#171717]">City</Label>
              <Input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} className="h-8 mt-1 text-xs" />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3 bg-[#fafafa] p-3 rounded-lg border border-[#e5e5e5]">
            <div>
              <Label className="text-[11px] font-semibold text-[#171717]">Rate (₹/kg)</Label>
              <Input type="number" value={form.baseRatePerKg} onChange={(e) => setForm({ ...form, baseRatePerKg: Number(e.target.value) })} className="h-8 mt-1 text-xs bg-white" />
            </div>
            <div>
              <Label className="text-[11px] font-semibold text-[#171717]">Credit Limit (₹)</Label>
              <Input type="number" value={form.creditLimit} onChange={(e) => setForm({ ...form, creditLimit: Number(e.target.value) })} className="h-8 mt-1 text-xs bg-white" />
            </div>
            <div>
              <Label className="text-[11px] font-semibold text-[#171717]">Terms</Label>
              <select
                value={form.creditTerms}
                onChange={(e) => setForm({ ...form, creditTerms: e.target.value })}
                className="w-full h-8 mt-1 text-xs bg-white border border-[#d5d7da] rounded-md px-2"
              >
                <option value="NET_7_DAYS">Net 7 Days</option>
                <option value="NET_15_DAYS">Net 15 Days</option>
                <option value="NET_30_DAYS">Net 30 Days</option>
              </select>
            </div>
          </div>

          <DialogFooter className="pt-2">
            <button type="button" onClick={onClose} className="inline-flex h-8 items-center rounded-md border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer">
              Cancel
            </button>
            <button type="submit" disabled={saving} className="inline-flex h-8 items-center rounded-md bg-[#286cf0] px-3 text-xs font-medium text-white hover:bg-[#1e5cd4] disabled:opacity-50 cursor-pointer">
              {saving ? "Creating..." : "Create Account"}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function NewOrderModal({
  clients,
  onClose,
  onSuccess,
}: {
  clients: B2BClient[];
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [b2bId, setB2bId] = useState(clients[0]?.b2bId || "");
  const [estimatedKg, setEstimatedKg] = useState(150);
  const [bagCount, setBagCount] = useState(3);
  const [pickupSlot, setPickupSlot] = useState("08:30 AM - 10:30 AM");
  const [instructions, setInstructions] = useState("");
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!b2bId) {
      toast.error("Select a commercial client.");
      return;
    }
    setSaving(true);
    try {
      await createB2BOrder({
        b2bId,
        estimatedKg: Number(estimatedKg),
        bagCount: Number(bagCount),
        pickupSlot,
        specialInstructions: instructions,
      });
      toast.success("Bulk dispatch scheduled.");
      onSuccess();
    } catch (err: any) {
      toast.error(err?.message || "Failed to schedule order");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-md bg-white border-[#e5e5e5]">
        <DialogHeader>
          <DialogTitle className="text-base font-semibold text-[#171717] flex items-center gap-2">
            <Truck className="size-4 text-[#05ac5f]" />
            Schedule Bulk Dispatch
          </DialogTitle>
          <DialogDescription className="text-xs text-[#717680]">
            Assign bag barcodes and commercial pickup slot.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-3.5 py-2 text-xs">
          <div>
            <Label className="text-[11px] font-semibold text-[#171717]">Client</Label>
            <select
              value={b2bId}
              onChange={(e) => setB2bId(e.target.value)}
              className="w-full h-8 mt-1 text-xs bg-white border border-[#d5d7da] rounded-md px-2 font-medium"
            >
              {clients.map((c) => (
                <option key={c.b2bId} value={c.b2bId}>
                  {c.businessName} ({c.b2bId})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="text-[11px] font-semibold text-[#171717]">Est. Weight (kg)</Label>
              <Input type="number" value={estimatedKg} onChange={(e) => setEstimatedKg(Number(e.target.value))} className="h-8 mt-1 text-xs" required />
            </div>
            <div>
              <Label className="text-[11px] font-semibold text-[#171717]">Sealed Bags</Label>
              <Input type="number" min="1" max="20" value={bagCount} onChange={(e) => setBagCount(Number(e.target.value))} className="h-8 mt-1 text-xs" required />
            </div>
          </div>

          <div>
            <Label className="text-[11px] font-semibold text-[#171717]">Pickup Window</Label>
            <Input value={pickupSlot} onChange={(e) => setPickupSlot(e.target.value)} className="h-8 mt-1 text-xs" />
          </div>

          <div>
            <Label className="text-[11px] font-semibold text-[#171717]">Instructions</Label>
            <Textarea value={instructions} onChange={(e) => setInstructions(e.target.value)} placeholder="Loading bay / supervisor details" className="h-16 text-xs" />
          </div>

          <DialogFooter>
            <button type="button" onClick={onClose} className="inline-flex h-8 items-center rounded-md border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer">
              Cancel
            </button>
            <button type="submit" disabled={saving} className="inline-flex h-8 items-center rounded-md bg-[#05ac5f] px-3 text-xs font-medium text-white hover:bg-[#048a4c] disabled:opacity-50 cursor-pointer">
              {saving ? "Scheduling..." : "Create Dispatch"}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function AssignLogisticsModal({
  order,
  onClose,
  onSuccess,
}: {
  order: B2BOrder;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [driverName, setDriverName] = useState(order.assignedDriver?.name || "");
  const [driverPhone, setDriverPhone] = useState(order.assignedDriver?.phone || "");
  const [vehicleType, setVehicleType] = useState(order.assignedDriver?.vehicleType || "cargo");
  const [hubName, setHubName] = useState(order.assignedHub?.name || "Central Commercial Hub");
  const [saving, setSaving] = useState(false);

  const handleAssign = async () => {
    if (!driverName.trim()) {
      toast.error("Driver name is required.");
      return;
    }
    setSaving(true);
    try {
      await assignB2BOrderLogistics(order.orderCode, {
        driverName,
        driverPhone,
        vehicleType,
        hubName,
      });
      toast.success("Logistics assigned.");
      onSuccess();
    } catch (err: any) {
      toast.error(err?.message || "Failed to assign logistics");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-md bg-white border-[#e5e5e5]">
        <DialogHeader>
          <DialogTitle className="text-base font-semibold text-[#171717] flex items-center gap-2">
            <Truck className="size-4 text-[#286cf0]" />
            Assign Cargo Driver: {order.orderCode}
          </DialogTitle>
          <DialogDescription className="text-xs text-[#717680]">
            {order.businessName} · Est. {order.estimatedKg} kg
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3.5 py-2 text-xs">
          <div>
            <Label className="text-[11px] font-semibold text-[#171717]">Driver / Captain Name *</Label>
            <Input value={driverName} onChange={(e) => setDriverName(e.target.value)} placeholder="Driver full name" className="h-8 mt-1 text-xs" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="text-[11px] font-semibold text-[#171717]">Driver Phone</Label>
              <Input value={driverPhone} onChange={(e) => setDriverPhone(e.target.value)} placeholder="+91 ..." className="h-8 mt-1 text-xs" />
            </div>
            <div>
              <Label className="text-[11px] font-semibold text-[#171717]">Vehicle Type</Label>
              <select
                value={vehicleType}
                onChange={(e) => setVehicleType(e.target.value as any)}
                className="w-full h-8 mt-1 text-xs bg-white border border-[#d5d7da] rounded-md px-2"
              >
                <option value="cargo">Commercial Van / Cargo</option>
                <option value="auto">Auto / 3-Wheeler</option>
                <option value="van">Mini Truck</option>
                <option value="bike">Heavy Two-Wheeler</option>
              </select>
            </div>
          </div>
          <div>
            <Label className="text-[11px] font-semibold text-[#171717]">Processing Hub</Label>
            <Input value={hubName} onChange={(e) => setHubName(e.target.value)} className="h-8 mt-1 text-xs" />
          </div>
        </div>

        <DialogFooter>
          <button type="button" onClick={onClose} className="inline-flex h-8 items-center rounded-md border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer">
            Cancel
          </button>
          <button type="button" onClick={handleAssign} disabled={saving} className="inline-flex h-8 items-center rounded-md bg-[#286cf0] px-3 text-xs font-medium text-white hover:bg-[#1e5cd4] disabled:opacity-50 cursor-pointer">
            {saving ? "Saving..." : "Confirm Dispatch"}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function RecordWeighInModal({
  order,
  onClose,
  onSuccess,
}: {
  order: B2BOrder;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [stage, setStage] = useState<"doorstep" | "hub">("hub");
  const [scaleWeight, setScaleWeight] = useState<number>(order.doorstepScaleKg || order.estimatedKg || 150);
  const [tareWeight, setTareWeight] = useState<number>(order.tareWeightKg || 3);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async () => {
    setSaving(true);
    try {
      await recordB2BWeighIn(order.orderCode, {
        stage,
        scaleWeightKg: Number(scaleWeight),
        tareWeightKg: stage === "hub" ? Number(tareWeight) : 0,
        bagBarcodes: order.bagBarcodes,
      });
      toast.success(`${stage === "doorstep" ? "Doorstep" : "Hub Net"} weight recorded.`);
      onSuccess();
    } catch (err: any) {
      toast.error(err?.message || "Failed to record weigh-in");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-md bg-white border-[#e5e5e5]">
        <DialogHeader>
          <DialogTitle className="text-base font-semibold text-[#171717] flex items-center gap-2">
            <Scale className="size-4 text-[#286cf0]" />
            Record Scale Weigh-In: {order.orderCode}
          </DialogTitle>
          <DialogDescription className="text-xs text-[#717680]">
            Dual-scale custody reconciliation.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3.5 py-2 text-xs">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setStage("doorstep")}
              className={`py-2 px-3 rounded-md text-xs font-semibold border cursor-pointer ${
                stage === "doorstep" ? "bg-[#286cf0] text-white border-[#286cf0]" : "bg-white text-[#171717] border-[#d5d7da]"
              }`}
            >
              1. Doorstep Scale
            </button>
            <button
              type="button"
              onClick={() => setStage("hub")}
              className={`py-2 px-3 rounded-md text-xs font-semibold border cursor-pointer ${
                stage === "hub" ? "bg-[#286cf0] text-white border-[#286cf0]" : "bg-white text-[#171717] border-[#d5d7da]"
              }`}
            >
              2. Hub Scale
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="text-[11px] font-semibold text-[#171717]">Gross Reading (kg) *</Label>
              <Input type="number" step="0.1" value={scaleWeight} onChange={(e) => setScaleWeight(Number(e.target.value))} className="h-8 mt-1 text-xs" required />
            </div>
            {stage === "hub" && (
              <div>
                <Label className="text-[11px] font-semibold text-[#171717]">Tare Weight (kg)</Label>
                <Input type="number" step="0.1" value={tareWeight} onChange={(e) => setTareWeight(Number(e.target.value))} className="h-8 mt-1 text-xs" />
              </div>
            )}
          </div>

          {stage === "hub" && order.doorstepScaleKg ? (
            <div className="bg-[#fafafa] p-3 rounded-md border border-[#e5e5e5] text-xs">
              Doorstep: <span className="font-semibold">{order.doorstepScaleKg} kg</span> vs Hub Net:{" "}
              <span className="font-semibold">{Math.max(0, scaleWeight - tareWeight).toFixed(1)} kg</span>
            </div>
          ) : null}
        </div>

        <DialogFooter>
          <button type="button" onClick={onClose} className="inline-flex h-8 items-center rounded-md border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer">
            Cancel
          </button>
          <button type="button" onClick={handleSubmit} disabled={saving} className="inline-flex h-8 items-center rounded-md bg-[#286cf0] px-3 text-xs font-medium text-white hover:bg-[#1e5cd4] disabled:opacity-50 cursor-pointer">
            {saving ? "Saving..." : "Save Weight"}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function RecordPaymentModal({
  invoice,
  onClose,
  onSuccess,
}: {
  invoice: B2BInvoice;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [utrNumber, setUtrNumber] = useState("");
  const [amount, setAmount] = useState<number>(invoice.balanceDue || invoice.totalAmount || 0);
  const [bankName, setBankName] = useState("NEFT / RTGS Corporate Bank");
  const [tdsDeducted, setTdsDeducted] = useState(0);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!utrNumber.trim()) {
      toast.error("UTR reference is required.");
      return;
    }
    setSaving(true);
    try {
      await recordB2BPayment(invoice.invoiceNumber, {
        utrNumber,
        amount: Number(amount),
        bankName,
        tdsDeducted: Number(tdsDeducted),
      });
      toast.success(`Payment ₹${amount} recorded.`);
      onSuccess();
    } catch (err: any) {
      toast.error(err?.message || "Failed to record payment");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-md bg-white border-[#e5e5e5]">
        <DialogHeader>
          <DialogTitle className="text-base font-semibold text-[#171717] flex items-center gap-2">
            <CreditCard className="size-4 text-[#05ac5f]" />
            Record Bank UTR Payment
          </DialogTitle>
          <DialogDescription className="text-xs text-[#717680]">
            <span className="font-mono font-semibold text-[#171717]">{invoice.invoiceNumber}</span> · {invoice.businessName}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-3.5 py-2 text-xs">
          <div>
            <Label className="text-[11px] font-semibold text-[#171717]">Bank UTR Number *</Label>
            <Input value={utrNumber} onChange={(e) => setUtrNumber(e.target.value.toUpperCase())} placeholder="HDFCR520..." className="h-8 mt-1 text-xs font-mono uppercase" required />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="text-[11px] font-semibold text-[#171717]">Amount Received (₹) *</Label>
              <Input type="number" value={amount} onChange={(e) => setAmount(Number(e.target.value))} className="h-8 mt-1 text-xs" required />
            </div>
            <div>
              <Label className="text-[11px] font-semibold text-[#171717]">TDS Deducted (₹)</Label>
              <Input type="number" value={tdsDeducted} onChange={(e) => setTdsDeducted(Number(e.target.value))} className="h-8 mt-1 text-xs" />
            </div>
          </div>
          <div>
            <Label className="text-[11px] font-semibold text-[#171717]">Remittance Bank</Label>
            <Input value={bankName} onChange={(e) => setBankName(e.target.value)} className="h-8 mt-1 text-xs" />
          </div>
          <DialogFooter>
            <button type="button" onClick={onClose} className="inline-flex h-8 items-center rounded-md border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer">
              Cancel
            </button>
            <button type="submit" disabled={saving} className="inline-flex h-8 items-center rounded-md bg-[#05ac5f] px-3 text-xs font-medium text-white hover:bg-[#048a4c] disabled:opacity-50 cursor-pointer">
              {saving ? "Recording..." : "Confirm Payment"}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ScheduleTrialModal({
  lead,
  onClose,
  onSuccess,
}: {
  lead: B2BClient;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [trialDate, setTrialDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [pickupSlot, setPickupSlot] = useState("10:00 AM - 12:00 PM");
  const [instructions, setInstructions] = useState("Wash & steam press 20 kg test batch");
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await scheduleB2BTrial(lead.b2bId, { trialDate, pickupSlot, instructions });
      toast.success("20 kg trial scheduled.");
      onSuccess();
    } catch (err: any) {
      toast.error(err?.message || "Failed to schedule trial");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-md bg-white border-[#e5e5e5]">
        <DialogHeader>
          <DialogTitle className="text-base font-semibold text-[#171717] flex items-center gap-2">
            <Calendar className="size-4 text-[#286cf0]" />
            Schedule Commercial Trial (20 kg)
          </DialogTitle>
          <DialogDescription className="text-xs text-[#717680]">
            {lead.businessName} ({lead.category})
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-3.5 py-2 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="text-[11px] font-semibold text-[#171717]">Trial Date</Label>
              <Input type="date" value={trialDate} onChange={(e) => setTrialDate(e.target.value)} className="h-8 mt-1 text-xs" required />
            </div>
            <div>
              <Label className="text-[11px] font-semibold text-[#171717]">Pickup Slot</Label>
              <Input value={pickupSlot} onChange={(e) => setPickupSlot(e.target.value)} className="h-8 mt-1 text-xs" />
            </div>
          </div>
          <div>
            <Label className="text-[11px] font-semibold text-[#171717]">Instructions</Label>
            <Textarea value={instructions} onChange={(e) => setInstructions(e.target.value)} className="h-16 text-xs" />
          </div>
          <DialogFooter>
            <button type="button" onClick={onClose} className="inline-flex h-8 items-center rounded-md border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer">
              Cancel
            </button>
            <button type="submit" disabled={saving} className="inline-flex h-8 items-center rounded-md bg-[#286cf0] px-3 text-xs font-medium text-white hover:bg-[#1e5cd4] disabled:opacity-50 cursor-pointer">
              {saving ? "Scheduling..." : "Confirm Trial"}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function GenerateInvoiceModal({
  client,
  onClose,
  onSuccess,
}: {
  client: B2BClient;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [period, setPeriod] = useState(() =>
    new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric" }).format(new Date())
  );
  const [totalKg, setTotalKg] = useState(250);
  const [ratePerKg, setRatePerKg] = useState(client.contract?.baseRatePerKg || 32);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await generateB2BInvoice({
        b2bId: client.b2bId,
        billingPeriod: period,
        totalKg: Number(totalKg),
        ratePerKg: Number(ratePerKg),
      });
      toast.success("GST Tax Invoice generated.");
      onSuccess();
    } catch (err: any) {
      toast.error(err?.message || "Failed to generate invoice");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-md bg-white border-[#e5e5e5]">
        <DialogHeader>
          <DialogTitle className="text-base font-semibold text-[#171717] flex items-center gap-2">
            <FileText className="size-4 text-[#05ac5f]" />
            Generate Monthly GST Invoice
          </DialogTitle>
          <DialogDescription className="text-xs text-[#717680]">
            {client.businessName} · GSTIN: {client.gstin || "Exempt"}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-3.5 py-2 text-xs">
          <div>
            <Label className="text-[11px] font-semibold text-[#171717]">Billing Period</Label>
            <Input value={period} onChange={(e) => setPeriod(e.target.value)} className="h-8 mt-1 text-xs" required />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="text-[11px] font-semibold text-[#171717]">Billed Volume (kg)</Label>
              <Input type="number" value={totalKg} onChange={(e) => setTotalKg(Number(e.target.value))} className="h-8 mt-1 text-xs" required />
            </div>
            <div>
              <Label className="text-[11px] font-semibold text-[#171717]">Rate (₹/kg)</Label>
              <Input type="number" value={ratePerKg} onChange={(e) => setRatePerKg(Number(e.target.value))} className="h-8 mt-1 text-xs" required />
            </div>
          </div>

          <div className="bg-[#fafafa] p-3 rounded-lg border border-[#e5e5e5] space-y-1">
            <div className="flex justify-between text-[#717680]">
              <span>Taxable Value</span>
              <span className="font-semibold text-[#171717] tabular-nums">₹{(totalKg * ratePerKg).toFixed(2)}</span>
            </div>
            <div className="flex justify-between text-[#717680]">
              <span>18% GST (CGST + SGST)</span>
              <span className="tabular-nums">₹{(totalKg * ratePerKg * 0.18).toFixed(2)}</span>
            </div>
            <div className="flex justify-between font-semibold text-[#171717] pt-1 border-t border-[#e5e5e5]">
              <span>Grand Total</span>
              <span className="text-[#05ac5f] tabular-nums">₹{(totalKg * ratePerKg * 1.18).toFixed(2)}</span>
            </div>
          </div>

          <DialogFooter>
            <button type="button" onClick={onClose} className="inline-flex h-8 items-center rounded-md border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer">
              Cancel
            </button>
            <button type="submit" disabled={saving} className="inline-flex h-8 items-center rounded-md bg-[#05ac5f] px-3 text-xs font-medium text-white hover:bg-[#048a4c] disabled:opacity-50 cursor-pointer">
              {saving ? "Compiling..." : "Generate Invoice"}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}


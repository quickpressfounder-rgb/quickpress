import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Check, Save } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import { Textarea } from "@/shared/ui/textarea";
import { updateCrmProfile, type CrmEntityType } from "../../api/crm";

interface CrmEditFormState {
  name: string;
  businessName: string;
  ownerName: string;
  phone: string;
  email: string;
  city: string;
  state: string;
  pincode: string;
  address: string;
  isVip: boolean;
  partnerType: string;
  parentBrandName: string;
  commissionRate: number | string;
  minimumOrderValue: number | string;
  deliveryFleetMode: string;
  deliverySubsidyOwner: string;
  gstRegistrationType: string;
  entityType: string;
  gstin: string;
  pan: string;
  franchiseNocVerified: boolean;
  tumbleDryerVerified: boolean;
  isOpen: boolean;
  vehicleType: string;
  vehicleNumber: string;
  dlNumber: string;
  codLimit: number | string;
  assignedPincodes: string;
  bankName: string;
  accountHolder: string;
  accountNumber: string;
  ifsc: string;
  upiId: string;
}

const EMPTY_FORM: CrmEditFormState = {
  name: "",
  businessName: "",
  ownerName: "",
  phone: "",
  email: "",
  city: "Kasganj",
  state: "Uttar Pradesh",
  pincode: "",
  address: "",
  isVip: false,
  partnerType: "independent",
  parentBrandName: "",
  commissionRate: 25,
  minimumOrderValue: 249,
  deliveryFleetMode: "quickpress_fleet",
  deliverySubsidyOwner: "partner",
  gstRegistrationType: "unregistered",
  entityType: "individual_huf",
  gstin: "",
  pan: "",
  franchiseNocVerified: false,
  tumbleDryerVerified: false,
  isOpen: true,
  vehicleType: "Motorcycle",
  vehicleNumber: "",
  dlNumber: "",
  codLimit: 3000,
  assignedPincodes: "",
  bankName: "",
  accountHolder: "",
  accountNumber: "",
  ifsc: "",
  upiId: "",
};

export function CrmGlobalEditPanel({
  entityType,
  entityId,
  profile,
  onSaved,
}: {
  entityType: CrmEntityType;
  entityId: string;
  profile: Record<string, any>;
  onSaved: () => void;
}) {
  const queryClient = useQueryClient();
  const isCust = entityType === "customer";
  const isPartner = entityType === "partner";
  const isRider = entityType === "rider";

  const personal = (profile["personalDetails"] || profile["personal"] || {}) as Record<string, any>;
  const bank = (profile["bankDetails"] || profile["bank"] || profile["payouts"] || {}) as Record<string, any>;
  const vehicle = (profile["vehicleDetails"] || profile["vehicle"] || {}) as Record<string, any>;
  const header = (profile["header"] || {}) as Record<string, any>;

  const [form, setForm] = useState<CrmEditFormState>(EMPTY_FORM);
  const [auditReason, setAuditReason] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setForm({
      name: String(
        header["businessName"] ||
          profile["fullName"] ||
          profile["name"] ||
          personal["fullName"] ||
          ""
      ),
      businessName: String(
        header["businessName"] || profile["businessName"] || profile["name"] || ""
      ),
      ownerName: String(header["ownerName"] || profile["ownerName"] || ""),
      phone: String(header["phone"] || profile["phone"] || personal["phone"] || ""),
      email: String(header["email"] || profile["email"] || personal["email"] || ""),
      city: String(header["city"] || profile["city"] || personal["city"] || "Kasganj"),
      state: String(profile["state"] || personal["state"] || "Uttar Pradesh"),
      pincode: String(header["pincode"] || profile["pincode"] || personal["pincode"] || ""),
      address: String(profile["address"] || personal["address"] || ""),
      isVip: Boolean(profile["isVip"]),
      partnerType: String(header["partnerType"] || profile["partnerType"] || "independent"),
      parentBrandName: String(header["parentBrandName"] || profile["parentBrandName"] || ""),
      commissionRate:
        header["commissionRate"] !== undefined
          ? Math.round(Number(header["commissionRate"]) * 1000) / 10
          : profile["commissionRate"] !== undefined
          ? Math.round(Number(profile["commissionRate"]) * 1000) / 10
          : 25,
      minimumOrderValue: Number(
        header["minimumOrderValue"] ?? profile["minimumOrderValue"] ?? 249
      ),
      deliveryFleetMode: String(
        header["deliveryFleetMode"] ||
          profile["deliveryFleetMode"] ||
          (header["usesOwnRiders"] || profile["usesOwnRiders"]
            ? "partner_own_fleet"
            : "quickpress_fleet")
      ),
      deliverySubsidyOwner: String(
        header["deliverySubsidyOwner"] || profile["deliverySubsidyOwner"] || "partner"
      ),
      gstRegistrationType: String(
        header["gstRegistrationType"] || profile["gstRegistrationType"] || "unregistered"
      ),
      entityType: String(header["entityType"] || profile["entityType"] || "individual_huf"),
      gstin: String(header["gstin"] || profile["gstin"] || ""),
      pan: String(header["pan"] || profile["pan"] || personal["panNumber"] || ""),
      franchiseNocVerified: Boolean(
        header["franchiseNocVerified"] ?? profile["franchiseNocVerified"]
      ),
      tumbleDryerVerified: Boolean(
        header["tumbleDryerVerified"] ?? profile["tumbleDryerVerified"]
      ),
      isOpen: Boolean(header["isOpen"] ?? profile["isOpen"] ?? true),
      vehicleType: String(
        vehicle["type"] || profile["vehicleType"] || profile["vehicle"] || "Motorcycle"
      ),
      vehicleNumber: String(
        vehicle["plate"] || profile["vehicleNumber"] || profile["plate"] || ""
      ),
      dlNumber: String(profile["dlNumber"] || vehicle["drivingLicenseNumber"] || ""),
      codLimit: Number(profile["codLimit"] || 3000),
      assignedPincodes: Array.isArray(header["servicePincodes"] || profile["assignedPincodes"])
        ? (header["servicePincodes"] || profile["assignedPincodes"]).join(", ")
        : String(profile["pincode"] || ""),
      bankName: String(bank["bankName"] || profile["bankName"] || ""),
      accountHolder: String(bank["accountHolder"] || profile["accountHolder"] || ""),
      accountNumber: String(bank["accountNumber"] || profile["accountNumber"] || ""),
      ifsc: String(bank["ifsc"] || profile["ifsc"] || ""),
      upiId: String(bank["upiId"] || profile["upiId"] || ""),
    });
    setAuditReason("");
  }, [entityId, entityType, profile]);

  const setField = <K extends keyof CrmEditFormState>(k: K, v: CrmEditFormState[K]) =>
    setForm((prev) => ({ ...prev, [k]: v }));

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const sensitiveChanged =
      isPartner &&
      (Number(form.commissionRate) !==
        Math.round(Number(header["commissionRate"] ?? profile["commissionRate"] ?? 0.25) * 1000) /
          10 ||
        form.bankName !== String(bank["bankName"] || profile["bankName"] || "") ||
        form.accountNumber !== String(bank["accountNumber"] || profile["accountNumber"] || "") ||
        form.gstin !== String(header["gstin"] || profile["gstin"] || ""));

    if (sensitiveChanged && !auditReason.trim()) {
      toast.error("Please enter an Audit Reason for financial/commission/GST changes.");
      return;
    }

    setSaving(true);
    try {
      const payload: Record<string, any> = {
        phone: form.phone && form.phone !== "—" ? form.phone : undefined,
        email: form.email && form.email !== "—" ? form.email : undefined,
        city: form.city,
        state: form.state,
        pincode: form.pincode && form.pincode !== "—" ? form.pincode : undefined,
        auditReason: auditReason.trim() || "Updated via CRM 360 Global Editor",
      };

      if (isCust) {
        payload["name"] = form.name;
        payload["isVip"] = Boolean(form.isVip);
      } else if (isPartner) {
        payload["businessName"] = form.businessName;
        payload["ownerName"] = form.ownerName;
        payload["address"] = form.address;
        payload["isOpen"] = Boolean(form.isOpen);
        payload["partnerType"] = form.partnerType;
        payload["parentBrandName"] = form.parentBrandName || undefined;
        payload["commissionRate"] = Number(form.commissionRate || 25);
        payload["minimumOrderValue"] = Number(form.minimumOrderValue || 249);
        payload["deliveryFleetMode"] = form.deliveryFleetMode;
        payload["usesOwnRiders"] = form.deliveryFleetMode === "partner_own_fleet";
        payload["deliverySubsidyOwner"] = form.deliverySubsidyOwner;
        payload["gstRegistrationType"] = form.gstRegistrationType;
        payload["entityType"] = form.entityType;
        payload["gstin"] = form.gstin || undefined;
        payload["pan"] = form.pan || undefined;
        payload["franchiseNocVerified"] = Boolean(form.franchiseNocVerified);
        payload["tumbleDryerVerified"] = Boolean(form.tumbleDryerVerified);
        payload["servicePincodes"] = String(form.assignedPincodes || "")
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
        payload["bankName"] = form.bankName || undefined;
        payload["accountHolder"] = form.accountHolder || undefined;
        payload["accountNumber"] = form.accountNumber || undefined;
        payload["ifsc"] = form.ifsc || undefined;
        payload["upiId"] = form.upiId || undefined;
      } else if (isRider) {
        payload["fullName"] = form.name;
        payload["vehicleType"] = form.vehicleType;
        payload["vehicleNumber"] = form.vehicleNumber;
        payload["dlNumber"] = form.dlNumber && form.dlNumber !== "—" ? form.dlNumber : undefined;
        payload["codLimit"] = Number(form.codLimit || 3000);
        payload["assignedPincodes"] = String(form.assignedPincodes || "")
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
        payload["bankName"] = form.bankName && form.bankName !== "—" ? form.bankName : undefined;
        payload["accountHolder"] =
          form.accountHolder && form.accountHolder !== "—" ? form.accountHolder : undefined;
        payload["accountNumber"] =
          form.accountNumber && form.accountNumber !== "—" ? form.accountNumber : undefined;
        payload["ifsc"] = form.ifsc && form.ifsc !== "—" ? form.ifsc : undefined;
        payload["upiId"] = form.upiId && form.upiId !== "—" ? form.upiId : undefined;
      }

      await updateCrmProfile(entityType, entityId, payload);
      toast.success("Saved and synchronized globally across all apps & admin modules!");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["crm-profile"] }),
        queryClient.invalidateQueries({ queryKey: ["crm-search"] }),
        queryClient.invalidateQueries({ queryKey: ["crm-geo-pulse"] }),
        queryClient.invalidateQueries({ queryKey: ["crm-leaderboard"] }),
        queryClient.invalidateQueries({ queryKey: ["admin", "crm"] }),
        queryClient.invalidateQueries({ queryKey: ["admin", "customers"] }),
        queryClient.invalidateQueries({ queryKey: ["admin", "partners"] }),
        queryClient.invalidateQueries({ queryKey: ["admin", "riders"] }),
        queryClient.invalidateQueries({ queryKey: ["finance-v2"] }),
        queryClient.invalidateQueries({ queryKey: ["admin", "dashboard"] }),
      ]);
      onSaved();
    } catch (err: any) {
      toast.error(err?.message || "Failed to save global changes.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={handleSave}
      className="rounded-2xl border border-border bg-background p-5 sm:p-6 shadow-2xs space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
        <div>
          <h3 className="text-sm font-black text-foreground uppercase">
            Global Edit &amp; Cross-Platform Synchronization
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            Any change saved here updates Directory, Partner/Captain/Customer apps, Finance Engine &amp; Orders immediately.
          </p>
        </div>
        <Button type="submit" disabled={saving} className="h-9 px-4 text-xs font-bold">
          <Save className="size-3.5 mr-1.5" />
          {saving ? "Syncing Everywhere..." : "Save & Sync Everywhere"}
        </Button>
      </div>

      {/* Common Identity & Territory Fields */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
        {isPartner ? (
          <>
            <div>
              <label className="text-[10px] font-bold uppercase text-muted-foreground">Store Business Name</label>
              <Input value={form.businessName} onChange={(e) => setField("businessName", e.target.value)} className="mt-1" />
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase text-muted-foreground">Owner Legal Name</label>
              <Input value={form.ownerName} onChange={(e) => setField("ownerName", e.target.value)} className="mt-1" />
            </div>
          </>
        ) : (
          <div>
            <label className="text-[10px] font-bold uppercase text-muted-foreground">Full Name</label>
            <Input value={form.name} onChange={(e) => setField("name", e.target.value)} className="mt-1" />
          </div>
        )}
        <div>
          <label className="text-[10px] font-bold uppercase text-muted-foreground">Phone (+91 normalized)</label>
          <Input value={form.phone} onChange={(e) => setField("phone", e.target.value)} className="mt-1 font-mono" />
        </div>
        <div>
          <label className="text-[10px] font-bold uppercase text-muted-foreground">Email Address</label>
          <Input value={form.email} onChange={(e) => setField("email", e.target.value)} className="mt-1" />
        </div>
        <div>
          <label className="text-[10px] font-bold uppercase text-muted-foreground">City</label>
          <Input value={form.city} onChange={(e) => setField("city", e.target.value)} className="mt-1" />
        </div>
        <div>
          <label className="text-[10px] font-bold uppercase text-muted-foreground">State</label>
          <Input value={form.state} onChange={(e) => setField("state", e.target.value)} className="mt-1" />
        </div>
        <div>
          <label className="text-[10px] font-bold uppercase text-muted-foreground">Pincode</label>
          <Input value={form.pincode} onChange={(e) => setField("pincode", e.target.value)} className="mt-1 font-mono" />
        </div>
      </div>

      {/* Customer Specific */}
      {isCust && (
        <div className="rounded-xl border border-border bg-card p-4 flex items-center justify-between">
          <div>
            <p className="text-xs font-bold text-foreground">VIP Membership Flag</p>
            <p className="text-[11px] text-muted-foreground">Prioritizes support &amp; marks customer in VIP cohort across CRM</p>
          </div>
          <button
            type="button"
            onClick={() => setField("isVip", !form.isVip)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold cursor-pointer ${
              form.isVip ? "bg-primary text-primary-foreground border-primary" : "bg-background text-foreground border-border"
            }`}
          >
            <Check className="size-3.5" />
            {form.isVip ? "VIP Active" : "Standard"}
          </button>
        </div>
      )}

      {/* Partner Store Commercials, Collab, Fleet & GST */}
      {isPartner && (
        <div className="space-y-4 border-t border-border pt-4">
          <h4 className="text-xs font-black uppercase text-foreground">Store Operations, Collab Track, MOV &amp; GST Compliance</h4>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div className="md:col-span-2">
              <label className="text-[10px] font-bold uppercase text-muted-foreground">Store Address</label>
              <Input value={form.address} onChange={(e) => setField("address", e.target.value)} className="mt-1" />
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase text-muted-foreground">Store Availability</label>
              <select
                value={form.isOpen ? "open" : "closed"}
                onChange={(e) => setField("isOpen", e.target.value === "open")}
                className="mt-1 h-9 w-full rounded-xl border border-input bg-background px-3 font-bold"
              >
                <option value="open">Open &amp; Accepting Orders</option>
                <option value="closed">Temporarily Closed</option>
              </select>
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase text-muted-foreground">Partner Track</label>
              <select
                value={form.partnerType}
                onChange={(e) => setField("partnerType", e.target.value)}
                className="mt-1 h-9 w-full rounded-xl border border-input bg-background px-3 font-bold"
              >
                <option value="independent">Independent Laundromat</option>
                <option value="regional_chain">Regional Chain (Zero Royalty)</option>
                <option value="franchise_collab">National Franchise Collab</option>
              </select>
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase text-muted-foreground">Parent Brand (Collab)</label>
              <Input value={form.parentBrandName} onChange={(e) => setField("parentBrandName", e.target.value)} className="mt-1" />
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase text-muted-foreground">Service Pincodes (comma sep.)</label>
              <Input value={form.assignedPincodes} onChange={(e) => setField("assignedPincodes", e.target.value)} className="mt-1 font-mono" />
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase text-muted-foreground">Custom Commission (%)</label>
              <Input type="number" step="0.5" min="5" max="40" value={form.commissionRate} onChange={(e) => setField("commissionRate", e.target.value)} className="mt-1 font-bold" />
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase text-muted-foreground">Minimum Order Value (MOV ₹)</label>
              <Input type="number" min="99" value={form.minimumOrderValue} onChange={(e) => setField("minimumOrderValue", e.target.value)} className="mt-1 font-bold" />
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase text-muted-foreground">Delivery Fleet Mode</label>
              <select
                value={form.deliveryFleetMode}
                onChange={(e) => setField("deliveryFleetMode", e.target.value)}
                className="mt-1 h-9 w-full rounded-xl border border-input bg-background px-3 font-bold"
              >
                <option value="quickpress_fleet">QuickPress Fleet (Captains)</option>
                <option value="partner_own_fleet">Partner Own-Rider Fleet</option>
              </select>
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase text-muted-foreground">Free Delivery Subsidy Owner</label>
              <select
                value={form.deliverySubsidyOwner}
                onChange={(e) => setField("deliverySubsidyOwner", e.target.value)}
                className="mt-1 h-9 w-full rounded-xl border border-input bg-background px-3 font-bold"
              >
                <option value="partner">Partner Absorbs Free Delivery</option>
                <option value="platform">QuickPress Platform Subsidy</option>
              </select>
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase text-muted-foreground">GST Registration (Composition Blocked)</label>
              <select
                value={form.gstRegistrationType}
                onChange={(e) => setField("gstRegistrationType", e.target.value)}
                className="mt-1 h-9 w-full rounded-xl border border-input bg-background px-3 font-bold"
              >
                <option value="unregistered">Unregistered (&lt;₹20L Exempt)</option>
                <option value="regular">Regular GSTIN (18% GST + 0.5% TCS)</option>
              </select>
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase text-muted-foreground">GSTIN (15-char)</label>
              <Input value={form.gstin} onChange={(e) => setField("gstin", e.target.value.toUpperCase())} className="mt-1 font-mono uppercase" />
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase text-muted-foreground">PAN (10-char)</label>
              <Input value={form.pan} onChange={(e) => setField("pan", e.target.value.toUpperCase())} className="mt-1 font-mono uppercase" />
            </div>
            <div className="flex items-end gap-2 md:col-span-2">
              <label className="flex items-center gap-2 rounded-xl border border-border bg-card px-3 py-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(form.franchiseNocVerified)}
                  onChange={(e) => setField("franchiseNocVerified", e.target.checked)}
                />
                <span className="font-bold">Franchise NOC Verified</span>
              </label>
              <label className="flex items-center gap-2 rounded-xl border border-border bg-card px-3 py-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(form.tumbleDryerVerified)}
                  onChange={(e) => setField("tumbleDryerVerified", e.target.checked)}
                />
                <span className="font-bold">Commercial Tumble Dryer Verified (4H Express)</span>
              </label>
            </div>
          </div>
        </div>
      )}

      {/* Rider Fleet & Vehicle Specs */}
      {isRider && (
        <div className="space-y-4 border-t border-border pt-4">
          <h4 className="text-xs font-black uppercase text-foreground">Vehicle, Pincode Zones &amp; COD Limit</h4>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4 text-xs">
            <div>
              <label className="text-[10px] font-bold uppercase text-muted-foreground">Vehicle Type</label>
              <Input value={form.vehicleType} onChange={(e) => setField("vehicleType", e.target.value)} className="mt-1" />
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase text-muted-foreground">Plate Number</label>
              <Input value={form.vehicleNumber} onChange={(e) => setField("vehicleNumber", e.target.value.toUpperCase())} className="mt-1 font-mono uppercase" />
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase text-muted-foreground">Driving License</label>
              <Input value={form.dlNumber} onChange={(e) => setField("dlNumber", e.target.value.toUpperCase())} className="mt-1 font-mono uppercase" />
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase text-muted-foreground">COD Float Cap (₹)</label>
              <Input type="number" min="500" value={form.codLimit} onChange={(e) => setField("codLimit", e.target.value)} className="mt-1 font-bold" />
            </div>
            <div className="md:col-span-2">
              <label className="text-[10px] font-bold uppercase text-muted-foreground">Assigned Pincodes (comma separated)</label>
              <Input value={form.assignedPincodes} onChange={(e) => setField("assignedPincodes", e.target.value)} className="mt-1 font-mono" />
            </div>
          </div>
        </div>
      )}

      {/* Bank Settlement Rail (Partners & Riders) */}
      {(isPartner || isRider) && (
        <div className="space-y-4 border-t border-border pt-4">
          <h4 className="text-xs font-black uppercase text-foreground">Verified Bank &amp; UPI Settlement Rail</h4>
          <div className="grid grid-cols-1 md:grid-cols-5 gap-3 text-xs">
            <div>
              <label className="text-[10px] font-bold uppercase text-muted-foreground">Bank Name</label>
              <Input value={form.bankName} onChange={(e) => setField("bankName", e.target.value)} className="mt-1" />
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase text-muted-foreground">Account Holder</label>
              <Input value={form.accountHolder} onChange={(e) => setField("accountHolder", e.target.value)} className="mt-1" />
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase text-muted-foreground">Account Number</label>
              <Input value={form.accountNumber} onChange={(e) => setField("accountNumber", e.target.value)} className="mt-1 font-mono" />
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase text-muted-foreground">IFSC</label>
              <Input value={form.ifsc} onChange={(e) => setField("ifsc", e.target.value.toUpperCase())} className="mt-1 font-mono uppercase" />
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase text-muted-foreground">UPI VPA</label>
              <Input value={form.upiId} onChange={(e) => setField("upiId", e.target.value)} className="mt-1" />
            </div>
          </div>
        </div>
      )}

      {/* Audit Justification */}
      <div className="border-t border-border pt-4 text-xs">
        <label className="text-[10px] font-bold uppercase text-muted-foreground">
          Audit Justification Note (Required for Commission / GST / Bank changes)
        </label>
        <Textarea
          rows={2}
          placeholder="Document why this change is being synced globally..."
          value={auditReason}
          onChange={(e) => setAuditReason(e.target.value)}
          className="mt-1"
        />
      </div>
    </form>
  );
}

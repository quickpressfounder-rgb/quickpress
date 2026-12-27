import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Download, MapPin, Plus, Save, Search, Tag, Trash2, Users, X } from "lucide-react";
import { toast } from "sonner";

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
import { DataTable } from "../AdminUI";
import { PanelCard } from "../layout/PagePrimitives";
import {
  createCoupon,
  deleteCoupon,
  fetchCouponRedemptions,
  updateCoupon,
  updateReferralSettings,
  type Coupon,
  type CouponRedemption,
  type ReferralProgramSettings,
} from "../../api/coupons";
import { exportCsvData } from "../../lib/crm-pdf-export";

export function CreateCouponDialog({
  availableCities,
  defaultCity,
  disabled = false,
}: {
  availableCities: any[];
  defaultCity?: string | undefined;
  disabled?: boolean;
}) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);

  const [code, setCode] = useState("");
  const [type, setType] = useState<"percentage" | "flat" | "free_delivery">("percentage");
  const [discountPct, setDiscountPct] = useState("20");
  const [maxDiscount, setMaxDiscount] = useState("100");
  const [flatDiscount, setFlatDiscount] = useState("100");
  const [minOrder, setMinOrder] = useState("199");
  const [audience, setAudience] = useState("All Users");
  const [selectedCities, setSelectedCities] = useState<string[]>(defaultCity ? [defaultCity] : []);
  const [pincodesInput, setPincodesInput] = useState("");
  const [perUserLimit, setPerUserLimit] = useState("1");
  const [limit, setLimit] = useState("500");
  const [validTill, setValidTill] = useState("2026-12-31");
  const [badge, setBadge] = useState("");
  const [description, setDescription] = useState("");

  const handleGenerateCode = () => {
    const prefixes = ["PROMO", "SAVE", "OFF", "SUPER", "EXPRESS", "DEAL"];
    const prefix = prefixes[Math.floor(Math.random() * prefixes.length)];
    const num = Math.floor(10 + Math.random() * 90);
    setCode(`${prefix}${num}`);
  };

  const createMutation = useMutation({
    mutationFn: () => {
      const pins = pincodesInput
        .split(",")
        .map((p) => p.trim())
        .filter((p) => p.length === 6 && /^\d+$/.test(p));

      let valStr = `${discountPct}% OFF`;
      if (type === "flat") valStr = `₹${flatDiscount} OFF`;
      if (type === "free_delivery") valStr = "FREE DELIVERY";

      const todayStr = new Date().toISOString().slice(0, 10);
      if (validTill && validTill < todayStr) {
        throw new Error("Expiry date cannot be in the past.");
      }

      return createCoupon({
        code: (code || "NEWPROMO").toUpperCase().trim(),
        type,
        value: valStr,
        discountPct: type === "percentage" ? parseFloat(discountPct) || 20 : 0,
        maxDiscount: type === "percentage" ? parseFloat(maxDiscount) || 100 : parseFloat(flatDiscount) || 0,
        flatDiscount: parseFloat(flatDiscount) || 0,
        minOrder: parseFloat(minOrder) || 0,
        audience,
        cities: selectedCities,
        pincodes: pins,
        perUserLimit: parseInt(perUserLimit) || 1,
        limit: parseInt(limit) || 500,
        validTill,
        badge,
        description: description || `${valStr} on orders above ₹${minOrder}`,
        status: "Active",
      });
    },
    onSuccess: () => {
      toast.success("Promo campaign created.");
      setOpen(false);
      setCode("");
      setDescription("");
      queryClient.invalidateQueries({ queryKey: ["admin", "coupons"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "coupons", "stats"] });
    },
    onError: (err: any) => toast.error(err?.message || "Failed to create coupon."),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#286cf0] px-3 text-xs font-medium text-white hover:bg-[#1e5cd4] disabled:opacity-40 cursor-pointer"
        >
          <Plus className="size-3.5" />
          <span>Create Coupon</span>
        </button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-xl max-h-[90vh] overflow-y-auto bg-white text-[#171717] border-[#e5e5e5]">
        <DialogHeader>
          <DialogTitle className="text-base font-semibold flex items-center gap-2">
            <Tag className="size-4 text-[#286cf0]" />
            <span>Launch Promo Campaign</span>
          </DialogTitle>
          <DialogDescription className="text-xs text-[#717680]">
            Configure discount mechanics, city targeting and redemption caps.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3.5 py-2 text-xs">
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <Label className="text-[11px] font-semibold">Coupon Code *</Label>
              <button type="button" onClick={handleGenerateCode} className="text-[11px] font-semibold text-[#286cf0] hover:underline cursor-pointer">
                Auto-Generate
              </button>
            </div>
            <Input
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="FESTIVE50, KASGANJ100"
              className="font-mono text-sm font-semibold uppercase h-9 tracking-wider"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-[11px] font-semibold">Discount Type</Label>
              <Select value={type} onValueChange={(v: any) => setType(v)}>
                <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="percentage">% Percentage Discount</SelectItem>
                  <SelectItem value="flat">₹ Flat Discount</SelectItem>
                  <SelectItem value="free_delivery">Free Delivery</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {type === "percentage" ? (
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold">Discount (%)</Label>
                <Input type="number" value={discountPct} onChange={(e) => setDiscountPct(e.target.value)} className="h-8 text-xs" />
              </div>
            ) : type === "flat" ? (
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold">Flat Discount (₹)</Label>
                <Input type="number" value={flatDiscount} onChange={(e) => setFlatDiscount(e.target.value)} className="h-8 text-xs" />
              </div>
            ) : (
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold">Max Fee Waived (₹)</Label>
                <Input type="number" value={maxDiscount} onChange={(e) => setMaxDiscount(e.target.value)} className="h-8 text-xs" />
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-[11px] font-semibold">Min Order Value (₹)</Label>
              <Input type="number" value={minOrder} onChange={(e) => setMinOrder(e.target.value)} className="h-8 text-xs" />
            </div>
            {type === "percentage" && (
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold">Max Discount Cap (₹)</Label>
                <Input type="number" value={maxDiscount} onChange={(e) => setMaxDiscount(e.target.value)} className="h-8 text-xs" />
              </div>
            )}
          </div>

          <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3 space-y-2">
            <Label className="text-[11px] font-semibold flex items-center gap-1.5">
              <MapPin className="size-3.5 text-[#286cf0]" />
              <span>City Territory Targeting (Empty = All Cities)</span>
            </Label>
            <div className="flex flex-wrap gap-1.5">
              {availableCities.map((c) => {
                const isSelected = selectedCities.includes(c.city);
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() =>
                      setSelectedCities((prev) =>
                        isSelected ? prev.filter((item) => item !== c.city) : [...prev, c.city]
                      )
                    }
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-medium cursor-pointer ${
                      isSelected ? "bg-[#286cf0] text-white" : "bg-white text-[#171717] border border-[#e5e5e5]"
                    }`}
                  >
                    {isSelected && <Check className="size-3" />}
                    <span>{c.city}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1">
            <Label className="text-[11px] font-semibold">Specific Pincodes (Optional)</Label>
            <Input value={pincodesInput} onChange={(e) => setPincodesInput(e.target.value)} placeholder="207123, 207124" className="h-8 text-xs font-mono" />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1">
              <Label className="text-[11px] font-semibold">Audience</Label>
              <Select value={audience} onValueChange={setAudience}>
                <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="All Users">All Customers</SelectItem>
                  <SelectItem value="New Customers">New Customers</SelectItem>
                  <SelectItem value="Returning Customers">Returning Customers</SelectItem>
                  <SelectItem value="VIP Members">VIP Members</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-[11px] font-semibold">Per User</Label>
              <Select value={perUserLimit} onValueChange={setPerUserLimit}>
                <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="1">1x</SelectItem>
                  <SelectItem value="2">2x</SelectItem>
                  <SelectItem value="5">5x</SelectItem>
                  <SelectItem value="999">Unlimited</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-[11px] font-semibold">Campaign Cap</Label>
              <Input type="number" value={limit} onChange={(e) => setLimit(e.target.value)} className="h-8 text-xs" />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-[11px] font-semibold">Valid Till</Label>
              <Input type="date" min={new Date().toISOString().split("T")[0]} value={validTill} onChange={(e) => setValidTill(e.target.value)} className="h-8 text-xs" />
            </div>
            <div className="space-y-1">
              <Label className="text-[11px] font-semibold">Badge Tag (Optional)</Label>
              <Input value={badge} onChange={(e) => setBadge(e.target.value.toUpperCase())} placeholder="FESTIVE, VIP" className="h-8 text-xs uppercase" />
            </div>
          </div>

          <div className="space-y-1">
            <Label className="text-[11px] font-semibold">Offer Copy</Label>
            <Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Flat 20% off first pickup" className="h-8 text-xs" />
          </div>
        </div>

        <DialogFooter>
          <button type="button" onClick={() => setOpen(false)} className="inline-flex h-8 items-center rounded-md border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer">
            Cancel
          </button>
          <button
            type="button"
            onClick={() => createMutation.mutate()}
            disabled={createMutation.isPending || !code}
            className="inline-flex h-8 items-center rounded-md bg-[#286cf0] px-3 text-xs font-medium text-white hover:bg-[#1e5cd4] disabled:opacity-50 cursor-pointer"
          >
            {createMutation.isPending ? "Creating..." : "Create Coupon"}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function EditCouponDialog({
  coupon,
  availableCities,
  allowDelete,
  onClose,
}: {
  coupon: Coupon;
  availableCities: any[];
  allowDelete: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [minOrder, setMinOrder] = useState(String(coupon.minOrder));
  const [maxDiscount, setMaxDiscount] = useState(String(coupon.maxDiscount || 100));
  const [limit, setLimit] = useState(String(coupon.limit || 500));
  const [perUserLimit] = useState(String(coupon.perUserLimit || 1));
  const [validTill, setValidTill] = useState(coupon.validTill || "2026-12-31");
  const [status, setStatus] = useState(coupon.status);
  const [selectedCities, setSelectedCities] = useState<string[]>(coupon.cities || []);
  const [description, setDescription] = useState(coupon.description || "");

  const updateMutation = useMutation({
    mutationFn: () =>
      updateCoupon(coupon.id, {
        minOrder: parseFloat(minOrder) || 0,
        maxDiscount: parseFloat(maxDiscount) || 100,
        limit: parseInt(limit) || 500,
        perUserLimit: parseInt(perUserLimit) || 1,
        validTill,
        status,
        cities: selectedCities,
        description,
      }),
    onSuccess: () => {
      toast.success("Coupon updated.");
      onClose();
      queryClient.invalidateQueries({ queryKey: ["admin", "coupons"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "coupons", "stats"] });
    },
    onError: (err: any) => toast.error(err?.message || "Failed to update coupon."),
  });

  return (
    <Dialog open={Boolean(coupon)} onOpenChange={(open) => (!open && onClose())}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto bg-white text-[#171717] border-[#e5e5e5]">
        <DialogHeader>
          <DialogTitle className="text-base font-semibold flex items-center gap-2">
            <span>Edit Campaign:</span>
            <span className="font-mono bg-[#fafafa] border border-[#e5e5e5] px-2 py-0.5 rounded">{coupon.code}</span>
          </DialogTitle>
          <DialogDescription className="text-xs text-[#717680]">
            Update discount caps, territory targeting and status.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-2 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-[11px] font-semibold">Min Order (₹)</Label>
              <Input type="number" value={minOrder} onChange={(e) => setMinOrder(e.target.value)} className="h-8 text-xs" />
            </div>
            <div className="space-y-1">
              <Label className="text-[11px] font-semibold">Max Discount Cap (₹)</Label>
              <Input type="number" value={maxDiscount} onChange={(e) => setMaxDiscount(e.target.value)} className="h-8 text-xs" />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-[11px] font-semibold">Total Cap</Label>
              <Input type="number" value={limit} onChange={(e) => setLimit(e.target.value)} className="h-8 text-xs" />
            </div>
            <div className="space-y-1">
              <Label className="text-[11px] font-semibold">Status</Label>
              <Select value={status} onValueChange={(v: any) => setStatus(v)}>
                <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="Active">Active</SelectItem>
                  <SelectItem value="Paused">Paused</SelectItem>
                  <SelectItem value="Expired">Expired</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3 space-y-2">
            <Label className="text-[11px] font-semibold flex items-center gap-1.5">
              <MapPin className="size-3.5 text-[#286cf0]" />
              <span>Target Cities</span>
            </Label>
            <div className="flex flex-wrap gap-1.5">
              {availableCities.map((c) => {
                const isSelected = selectedCities.includes(c.city);
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() =>
                      setSelectedCities((prev) =>
                        isSelected ? prev.filter((item) => item !== c.city) : [...prev, c.city]
                      )
                    }
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-medium cursor-pointer ${
                      isSelected ? "bg-[#286cf0] text-white" : "bg-white text-[#171717] border border-[#e5e5e5]"
                    }`}
                  >
                    {isSelected && <Check className="size-3" />}
                    <span>{c.city}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-[11px] font-semibold">Valid Till</Label>
              <Input type="date" min={new Date().toISOString().split("T")[0]} value={validTill} onChange={(e) => setValidTill(e.target.value)} className="h-8 text-xs" />
            </div>
            <div className="space-y-1">
              <Label className="text-[11px] font-semibold">Offer Copy</Label>
              <Input value={description} onChange={(e) => setDescription(e.target.value)} className="h-8 text-xs" />
            </div>
          </div>
        </div>

        <DialogFooter className="pt-2 flex items-center justify-between sm:justify-between w-full">
          {allowDelete ? (
            <button
              type="button"
              onClick={async () => {
                try {
                  await deleteCoupon(coupon.id || (coupon as any)._id);
                  toast.success(`Coupon ${coupon.code} deleted.`);
                  onClose();
                  queryClient.invalidateQueries({ queryKey: ["admin", "coupons"] });
                  queryClient.invalidateQueries({ queryKey: ["admin", "coupons", "stats"] });
                } catch {
                  toast.error("Failed to delete coupon.");
                }
              }}
              className="inline-flex h-8 items-center gap-1 rounded-md border border-[#fecdca] bg-[#fef3f2] px-2.5 text-xs font-medium text-[#b42318] hover:bg-[#fee4e2] cursor-pointer"
            >
              <Trash2 className="size-3" />
              <span>Delete</span>
            </button>
          ) : (
            <span />
          )}

          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className="inline-flex h-8 items-center rounded-md border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer">
              Cancel
            </button>
            <button
              type="button"
              onClick={() => updateMutation.mutate()}
              disabled={updateMutation.isPending}
              className="inline-flex h-8 items-center rounded-md bg-[#286cf0] px-3 text-xs font-medium text-white hover:bg-[#1e5cd4] disabled:opacity-50 cursor-pointer"
            >
              {updateMutation.isPending ? "Saving..." : "Save Changes"}
            </button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function DeleteCouponConfirmDialog({
  coupon,
  isPending,
  onClose,
  onConfirm,
}: {
  coupon: Coupon | null;
  isPending: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <Dialog open={Boolean(coupon)} onOpenChange={(open) => (!open && onClose())}>
      <DialogContent className="sm:max-w-md bg-white text-[#171717] border-[#e5e5e5]">
        <DialogHeader>
          <DialogTitle className="text-base font-semibold">Delete Coupon Campaign</DialogTitle>
          <DialogDescription className="text-xs text-[#717680]">
            Permanently remove <span className="font-mono font-semibold text-[#171717]">{coupon?.code}</span> ({coupon?.value})?
          </DialogDescription>
        </DialogHeader>

        <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3 text-xs space-y-1">
          <div className="flex justify-between"><span className="text-[#717680]">Redeemed</span><span className="font-semibold">{coupon?.used || 0} times</span></div>
          <div className="flex justify-between">
            <span className="text-[#717680]">Territory</span>
            <span className="font-semibold">{coupon?.cities?.length ? coupon.cities.join(", ") : "All Cities"}</span>
          </div>
        </div>

        <DialogFooter>
          <button type="button" onClick={onClose} className="inline-flex h-8 items-center rounded-md border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer">
            Cancel
          </button>
          <button type="button" onClick={onConfirm} disabled={isPending} className="inline-flex h-8 items-center rounded-md bg-[#eb4137] px-3 text-xs font-medium text-white hover:bg-[#d92d20] disabled:opacity-50 cursor-pointer">
            {isPending ? "Deleting..." : "Delete Coupon"}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function RedemptionsAuditModal({ coupon, onClose }: { coupon: Coupon; onClose: () => void }) {
  const [modalSearch, setModalSearch] = useState("");

  const redemptionsQuery = useQuery({
    queryKey: ["admin", "coupons", coupon.id, "redemptions"],
    queryFn: () => fetchCouponRedemptions(coupon.id),
  });

  const redemptions = redemptionsQuery.data ?? [];
  const uniqueUsersCount = new Set(redemptions.map((r) => r.userPhone || r.userName || r.orderId).filter(Boolean)).size;
  const totalSavings = redemptions.reduce((sum, r) => sum + (r.discountAmount || 0), 0);
  const totalOrderGmv = redemptions.reduce((sum, r) => sum + (r.orderAmount || 0), 0);

  const filteredRedemptions = useMemo(() => {
    if (!modalSearch.trim()) return redemptions;
    const q = modalSearch.toLowerCase().trim();
    return redemptions.filter(
      (r) =>
        r.userName?.toLowerCase().includes(q) ||
        r.userPhone?.toLowerCase().includes(q) ||
        r.orderId?.toLowerCase().includes(q) ||
        r.city?.toLowerCase().includes(q) ||
        r.pincode?.toLowerCase().includes(q)
    );
  }, [redemptions, modalSearch]);

  const handleExportRedemptions = () => {
    exportCsvData(
      `Coupon_${coupon.code}_Redemptions_${new Date().toISOString().slice(0, 10)}.csv`,
      filteredRedemptions.map((r) => ({
        Customer: r.userName,
        Phone: r.userPhone,
        OrderID: r.orderId,
        City: r.city,
        Pincode: r.pincode,
        OrderAmount: r.orderAmount,
        DiscountSaved: r.discountAmount,
        RedeemedAt: r.redeemedAt,
      }))
    );
    toast.success("Redemptions CSV exported.");
  };

  return (
    <Dialog open={Boolean(coupon)} onOpenChange={(open) => (!open && onClose())}>
      <DialogContent className="sm:max-w-3xl max-h-[88vh] overflow-y-auto bg-white text-[#171717] border-[#e5e5e5]">
        <DialogHeader>
          <div className="flex items-center justify-between pr-6">
            <DialogTitle className="text-base font-semibold flex items-center gap-2">
              <Users className="size-4 text-[#286cf0]" />
              <span>Redemptions:</span>
              <span className="font-mono bg-[#fafafa] border border-[#e5e5e5] px-2 py-0.5 rounded">{coupon.code}</span>
            </DialogTitle>
            <button type="button" onClick={handleExportRedemptions} className="inline-flex h-7 items-center gap-1 rounded border border-[#d5d7da] bg-white px-2.5 text-[11px] font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer">
              <Download className="size-3.5 text-[#05ac5f]" /> Export CSV
            </button>
          </div>
          <DialogDescription className="text-xs text-[#717680]">
            Customer usage ledger for {coupon.code}.
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 py-1">
          <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3">
            <span className="text-[10px] text-[#717680] font-semibold uppercase block">Redemptions</span>
            <span className="text-base font-semibold tabular-nums">{redemptions.length} Orders</span>
          </div>
          <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3">
            <span className="text-[10px] text-[#717680] font-semibold uppercase block">Customers</span>
            <span className="text-base font-semibold tabular-nums">{uniqueUsersCount}</span>
          </div>
          <div className="rounded-lg border border-[#abefc6] bg-[#ecfdf3] p-3">
            <span className="text-[10px] text-[#027a48] font-semibold uppercase block">Discounts</span>
            <span className="text-base font-semibold text-[#027a48] tabular-nums">₹{totalSavings.toFixed(0)}</span>
          </div>
          <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3">
            <span className="text-[10px] text-[#717680] font-semibold uppercase block">Order GMV</span>
            <span className="text-base font-semibold tabular-nums">₹{totalOrderGmv.toFixed(0)}</span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-[#717680]" />
            <Input value={modalSearch} onChange={(e) => setModalSearch(e.target.value)} placeholder="Search customer, phone, order, city..." className="pl-8 h-8 text-xs" />
          </div>
          {modalSearch && (
            <button type="button" onClick={() => setModalSearch("")} className="inline-flex h-8 items-center gap-1 text-xs text-[#717680] hover:text-[#171717] cursor-pointer">
              <X className="size-3.5" /> Clear
            </button>
          )}
        </div>

        <DataTable
          loading={redemptionsQuery.isLoading}
          rows={filteredRedemptions}
          emptyMessage="No redemptions recorded yet."
          columns={[
            {
              key: "customer",
              label: "Customer",
              render: (r: CouponRedemption) => (
                <div>
                  <span className="font-semibold text-xs text-[#171717] block">{r.userName || "Customer"}</span>
                  <span className="text-[11px] text-[#717680] font-mono">{r.userPhone || ""}</span>
                </div>
              ),
            },
            { key: "orderId", label: "Order", render: (r: CouponRedemption) => <span className="font-mono text-xs font-semibold">#{r.orderId}</span> },
            { key: "location", label: "City / PIN", render: (r: CouponRedemption) => <span className="text-xs text-[#717680]">{r.city} {r.pincode ? `(${r.pincode})` : ""}</span> },
            { key: "amount", label: "Order", render: (r: CouponRedemption) => <span className="font-semibold text-xs tabular-nums">₹{r.orderAmount}</span> },
            {
              key: "discount",
              label: "Discount",
              render: (r: CouponRedemption) => (
                <span className="font-semibold text-xs text-[#027a48] bg-[#ecfdf3] px-2 py-0.5 rounded border border-[#abefc6] tabular-nums">
                  -₹{r.discountAmount}
                </span>
              ),
            },
            { key: "date", label: "Time", render: (r: CouponRedemption) => <span className="text-[11px] text-[#717680]">{r.redeemedAt.slice(0, 16).replace("T", " ")}</span> },
          ]}
        />

        <DialogFooter>
          <button type="button" onClick={onClose} className="inline-flex h-8 items-center rounded-md bg-[#286cf0] px-3 text-xs font-medium text-white hover:bg-[#1e5cd4] cursor-pointer">
            Close
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ReferralSettingsForm({
  initialSettings,
  canSave,
}: {
  initialSettings?: ReferralProgramSettings | undefined;
  canSave: boolean;
}) {
  const queryClient = useQueryClient();
  const [referrerReward, setReferrerReward] = useState(String(initialSettings?.referrerRewardAmount || 100));
  const [refereeDiscount, setRefereeDiscount] = useState(String(initialSettings?.refereeDiscountPercent || 20));
  const [minOrder, setMinOrder] = useState(String(initialSettings?.refereeMinOrderValue || 199));
  const [maxDiscount, setMaxDiscount] = useState(String(initialSettings?.refereeMaxDiscount || 100));
  const [headline, setHeadline] = useState(initialSettings?.headline || "Invite Friends, Earn ₹100");

  const updateMutation = useMutation({
    mutationFn: () =>
      updateReferralSettings({
        referrerRewardAmount: parseInt(referrerReward) || 100,
        refereeDiscountPercent: parseInt(refereeDiscount) || 20,
        refereeMinOrderValue: parseInt(minOrder) || 199,
        refereeMaxDiscount: parseInt(maxDiscount) || 100,
        headline,
      }),
    onSuccess: () => {
      toast.success("Referral rules updated.");
      queryClient.invalidateQueries({ queryKey: ["admin", "referral-settings"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "referral-stats"] });
    },
    onError: (err: any) => toast.error(err?.message || "Failed to update referral rules."),
  });

  return (
    <PanelCard title="Customer Referral Rules">
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="rounded-lg border border-[#abefc6] bg-[#ecfdf3] p-4 space-y-2">
            <span className="text-[11px] font-semibold uppercase text-[#027a48]">Referrer Wallet Reward (₹)</span>
            <Input type="number" disabled={!canSave} value={referrerReward} onChange={(e) => setReferrerReward(e.target.value)} className="h-9 text-sm font-semibold bg-white" />
          </div>
          <div className="rounded-lg border border-[#d5e3ff] bg-[#eff4ff] p-4 space-y-2">
            <span className="text-[11px] font-semibold uppercase text-[#286cf0]">Referee First Order Discount (%)</span>
            <Input type="number" disabled={!canSave} value={refereeDiscount} onChange={(e) => setRefereeDiscount(e.target.value)} className="h-9 text-sm font-semibold bg-white" />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div className="space-y-1">
            <Label className="text-[11px] font-semibold">Min Order Value (₹)</Label>
            <Input type="number" disabled={!canSave} value={minOrder} onChange={(e) => setMinOrder(e.target.value)} className="h-8 text-xs" />
          </div>
          <div className="space-y-1">
            <Label className="text-[11px] font-semibold">Max Discount Cap (₹)</Label>
            <Input type="number" disabled={!canSave} value={maxDiscount} onChange={(e) => setMaxDiscount(e.target.value)} className="h-8 text-xs" />
          </div>
          <div className="space-y-1">
            <Label className="text-[11px] font-semibold">Customer Banner Headline</Label>
            <Input disabled={!canSave} value={headline} onChange={(e) => setHeadline(e.target.value)} className="h-8 text-xs" />
          </div>
        </div>

        {canSave && (
          <button
            type="button"
            onClick={() => updateMutation.mutate()}
            disabled={updateMutation.isPending}
            className="inline-flex h-9 items-center gap-1.5 rounded-md bg-[#05ac5f] px-4 text-xs font-medium text-white hover:bg-[#048a4c] disabled:opacity-50 cursor-pointer"
          >
            <Save className="size-3.5" />
            <span>{updateMutation.isPending ? "Saving..." : "Save Referral Rules"}</span>
          </button>
        )}
      </div>
    </PanelCard>
  );
}


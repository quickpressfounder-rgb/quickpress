import { useMemo, useState } from "react";
import { CalendarPlus, Check, Crown, Percent, Search, UserPlus } from "lucide-react";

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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/ui/select";
import type {
  AdminGrantPayload,
  AdminPlanPayload,
  MembershipPlan,
  MembershipSubscriberItem,
} from "../../api/memberships";

export const BENEFIT_TEMPLATES: { id: string; title: string; description: string; icon: string }[] = [
  { id: "free-delivery", title: "Free Delivery Quota", description: "Zero delivery fee on qualifying orders", icon: "truck" },
  { id: "free-pickup", title: "Free Doorstep Pickup", description: "Doorstep pickup at ₹0 on all orders", icon: "package" },
  { id: "extra-discount", title: "Extra Member Discount", description: "Flat % off on laundry & dry clean orders", icon: "percent" },
  { id: "free-express", title: "Express Turnaround Pass", description: "Priority 4-8 hr turnaround pass", icon: "zap" },
  { id: "priority-processing", title: "Priority Queue Processing", description: "Fast-track processing at laundry hub", icon: "award" },
  { id: "surge-waiver", title: "100% Surge & Rain Waiver", description: "Zero peak surge or weather fees", icon: "shield-check" },
  { id: "priority-support", title: "24x7 Priority Support", description: "Dedicated support hotline and priority queue", icon: "headphones" },
  { id: "concierge-support", title: "Account Concierge", description: "Dedicated specialist for garment care", icon: "crown" },
  { id: "exclusive-rewards", title: "Early Access Vouchers", description: "Exclusive seasonal promo drops", icon: "gift" },
];

export function MembershipPlanModal({
  open,
  editingPlanId,
  planForm,
  setPlanForm,
  isPending,
  onClose,
  onSave,
}: {
  open: boolean;
  editingPlanId: string | null;
  planForm: AdminPlanPayload;
  setPlanForm: React.Dispatch<React.SetStateAction<AdminPlanPayload>>;
  isPending: boolean;
  onClose: () => void;
  onSave: () => void;
}) {
  const toggleBenefit = (template: { id: string; title: string; description: string; icon: string }) => {
    const exists = planForm.benefits.some((b) => b.id === template.id || b.title === template.title);
    setPlanForm((prev) => ({
      ...prev,
      benefits: exists
        ? prev.benefits.filter((b) => b.id !== template.id && b.title !== template.title)
        : [...prev.benefits, { ...template }],
    }));
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto bg-white text-[#171717] border-[#e5e5e5]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base font-semibold">
            <Crown className="size-4 text-[#f59e0b]" />
            <span>{editingPlanId ? `Configure Tier: ${planForm.name}` : "Create VIP Membership Tier"}</span>
          </DialogTitle>
          <DialogDescription className="text-xs text-[#717680]">
            Pricing, discount percentage, free delivery quota and perks.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1 sm:col-span-2">
              <Label className="text-[11px] font-semibold">Tier Name *</Label>
              <Input placeholder="Silver, Gold, Platinum, Elite" value={planForm.name} onChange={(e) => setPlanForm({ ...planForm, name: e.target.value })} className="h-8 text-xs font-semibold" />
            </div>
            <div className="space-y-1">
              <Label className="text-[11px] font-semibold">Badge Tag</Label>
              <Input placeholder="POPULAR" value={planForm.badge} onChange={(e) => setPlanForm({ ...planForm, badge: e.target.value.toUpperCase() })} className="h-8 text-xs uppercase" />
            </div>
          </div>

          <div className="space-y-1">
            <Label className="text-[11px] font-semibold">Tagline</Label>
            <Input placeholder="15 Free deliveries/mo + 15% extra discount" value={planForm.tagline} onChange={(e) => setPlanForm({ ...planForm, tagline: e.target.value })} className="h-8 text-xs" />
          </div>

          <div className="grid grid-cols-3 gap-3 bg-[#fafafa] p-3 rounded-lg border border-[#e5e5e5]">
            <div className="space-y-1">
              <Label className="text-[11px] font-semibold">Monthly (₹) *</Label>
              <Input type="number" value={planForm.monthlyPrice} onChange={(e) => setPlanForm({ ...planForm, monthlyPrice: Number(e.target.value) })} className="h-8 text-xs bg-white" />
            </div>
            <div className="space-y-1">
              <Label className="text-[11px] font-semibold">Quarterly (₹)</Label>
              <Input type="number" value={planForm.quarterlyPrice || 0} onChange={(e) => setPlanForm({ ...planForm, quarterlyPrice: Number(e.target.value) })} className="h-8 text-xs bg-white" />
            </div>
            <div className="space-y-1">
              <Label className="text-[11px] font-semibold">Yearly (₹) *</Label>
              <Input type="number" value={planForm.yearlyPrice} onChange={(e) => setPlanForm({ ...planForm, yearlyPrice: Number(e.target.value) })} className="h-8 text-xs bg-white" />
            </div>
          </div>

          <div className="rounded-lg border border-[#e5e5e5] bg-white p-3 space-y-3">
            <Label className="text-[11px] font-semibold uppercase tracking-wider flex items-center gap-1.5">
              <Percent className="size-3.5 text-[#05ac5f]" />
              <span>Discounts & Quotas</span>
            </Label>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold">Extra Discount (%)</Label>
                <Input type="number" min="0" max="100" value={planForm.discountPercent} onChange={(e) => setPlanForm({ ...planForm, discountPercent: Number(e.target.value) })} className="h-8 text-xs" />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold">Free Deliveries/Mo</Label>
                <Input type="number" min="0" value={planForm.monthlyOrderLimit || 0} onChange={(e) => setPlanForm({ ...planForm, monthlyOrderLimit: Number(e.target.value) })} className="h-8 text-xs" />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold">Express Passes</Label>
                <Input type="number" min="0" value={planForm.freeExpressCount || 0} onChange={(e) => setPlanForm({ ...planForm, freeExpressCount: Number(e.target.value) })} className="h-8 text-xs" />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold">Free Del Min (₹)</Label>
                <Input type="number" min="0" value={planForm.freeDeliveryMinOrder} onChange={(e) => setPlanForm({ ...planForm, freeDeliveryMinOrder: Number(e.target.value) })} className="h-8 text-xs" />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-1">
              <label className="flex items-center gap-2 p-2 rounded border border-[#e5e5e5] cursor-pointer hover:bg-[#fafafa]">
                <input type="checkbox" checked={planForm.freePickup} onChange={(e) => setPlanForm({ ...planForm, freePickup: e.target.checked })} className="size-4 accent-[#05ac5f]" />
                <span className="text-xs font-medium">Free Pickup</span>
              </label>
              <label className="flex items-center gap-2 p-2 rounded border border-[#e5e5e5] cursor-pointer hover:bg-[#fafafa]">
                <input type="checkbox" checked={planForm.priorityProcessing} onChange={(e) => setPlanForm({ ...planForm, priorityProcessing: e.target.checked })} className="size-4 accent-[#286cf0]" />
                <span className="text-xs font-medium">Priority Queue</span>
              </label>
              <label className="flex items-center gap-2 p-2 rounded border border-[#e5e5e5] cursor-pointer hover:bg-[#fafafa]">
                <input type="checkbox" checked={planForm.surgeWaiver || false} onChange={(e) => setPlanForm({ ...planForm, surgeWaiver: e.target.checked })} className="size-4 accent-[#286cf0]" />
                <span className="text-xs font-medium">Surge Waiver</span>
              </label>
            </div>
          </div>

          <div className="space-y-2 border-t border-[#f0f0f0] pt-3">
            <Label className="text-[11px] font-semibold uppercase tracking-wider">Benefits Checklist</Label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {BENEFIT_TEMPLATES.map((tpl) => {
                const isSelected = planForm.benefits.some((b) => b.id === tpl.id || b.title === tpl.title);
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => toggleBenefit(tpl)}
                    className={`flex items-start gap-2 p-2.5 rounded-lg border text-left cursor-pointer ${
                      isSelected ? "border-[#286cf0] bg-[#eff4ff]" : "border-[#e5e5e5] hover:bg-[#fafafa]"
                    }`}
                  >
                    <div className={`flex size-4 items-center justify-center rounded border mt-0.5 shrink-0 ${isSelected ? "bg-[#286cf0] border-[#286cf0] text-white" : "border-[#d5d7da] bg-white"}`}>
                      {isSelected && <Check className="size-3" />}
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-[#171717]">{tpl.title}</p>
                      <p className="text-[11px] text-[#717680] leading-tight">{tpl.description}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <DialogFooter>
          <button type="button" onClick={onClose} className="inline-flex h-8 items-center rounded-md border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer">
            Cancel
          </button>
          <button type="button" onClick={onSave} disabled={isPending} className="inline-flex h-8 items-center rounded-md bg-[#286cf0] px-3 text-xs font-medium text-white hover:bg-[#1e5cd4] disabled:opacity-50 cursor-pointer">
            {isPending ? "Saving..." : "Save Tier"}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export type GrantFormState = {
  userId: string;
  userName?: string;
  planId: string;
  cycle: "monthly" | "yearly";
  days: number;
  reason: string;
  mode: "grant" | "extend";
};

export function GrantMembershipModal({
  open,
  plans,
  accounts = [],
  grantForm,
  setGrantForm,
  isPending,
  onClose,
  onConfirm,
}: {
  open: boolean;
  plans: MembershipPlan[];
  accounts?: MembershipSubscriberItem[];
  grantForm: GrantFormState;
  setGrantForm: React.Dispatch<React.SetStateAction<GrantFormState>>;
  isPending: boolean;
  onClose: () => void;
  onConfirm: (payload: { userId: string; payload: AdminGrantPayload; mode: "grant" | "extend" }) => void;
}) {
  const [accountSearch, setAccountSearch] = useState("");
  const isExtend = grantForm.mode === "extend";

  const filteredAccounts = useMemo(() => {
    const q = accountSearch.trim().toLowerCase();
    if (!q) return accounts.slice(0, 8);
    return accounts
      .filter(
        (a) =>
          a.userName.toLowerCase().includes(q) ||
          a.userPhone.toLowerCase().includes(q) ||
          a.userEmail.toLowerCase().includes(q) ||
          a.userId.toLowerCase().includes(q)
      )
      .slice(0, 8);
  }, [accounts, accountSearch]);

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md bg-white text-[#171717] border-[#e5e5e5]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base font-semibold">
            {isExtend ? (
              <CalendarPlus className="size-4 text-[#286cf0]" />
            ) : (
              <UserPlus className="size-4 text-[#05ac5f]" />
            )}
            <span>{isExtend ? "Extend VIP Membership" : "Activate / Grant VIP Membership"}</span>
          </DialogTitle>
          <DialogDescription className="text-xs text-[#717680]">
            {isExtend
              ? "Add extra validity days onto this customer's current VIP expiration date."
              : "Pick any customer account or enter Phone / Email / User ID to activate VIP."}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-2 text-xs">
          <div className="space-y-1.5">
            <Label className="text-[11px] font-semibold">Customer ID, Phone, or Email *</Label>
            <Input
              placeholder="usr-... or +9198... or customer@email.com"
              value={grantForm.userId}
              onChange={(e) => setGrantForm({ ...grantForm, userId: e.target.value })}
              className="h-8 text-xs font-mono"
            />
            {grantForm.userName && (
              <p className="text-[11px] font-medium text-[#027a48]">
                Selected: {grantForm.userName}
              </p>
            )}
          </div>

          {accounts.length > 0 && !isExtend && (
            <div className="space-y-1.5 rounded-md border border-[#e5e5e5] bg-[#fafafa] p-2">
              <div className="relative">
                <Search className="absolute left-2 top-1/2 -translate-y-1/2 size-3 text-[#717680]" />
                <input
                  placeholder="Quick search customer name or phone..."
                  value={accountSearch}
                  onChange={(e) => setAccountSearch(e.target.value)}
                  className="h-7 w-full rounded border border-[#d5d7da] bg-white pl-7 pr-2 text-[11px]"
                />
              </div>
              <div className="max-h-32 overflow-y-auto divide-y divide-[#efefef] rounded border border-[#e5e5e5] bg-white">
                {filteredAccounts.length === 0 ? (
                  <p className="p-2 text-[11px] text-[#717680]">No matching customer accounts.</p>
                ) : (
                  filteredAccounts.map((acc) => {
                    const selected = grantForm.userId === acc.userId;
                    return (
                      <button
                        key={acc.userId}
                        type="button"
                        onClick={() =>
                          setGrantForm({
                            ...grantForm,
                            userId: acc.userId,
                            userName: acc.userName,
                            ...(acc.planId && acc.planId !== "free" ? { planId: acc.planId } : {}),
                          })
                        }
                        className={`flex w-full items-center justify-between px-2.5 py-1.5 text-left text-[11px] hover:bg-[#eff4ff] cursor-pointer ${
                          selected ? "bg-[#eff4ff]" : ""
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-[#171717] truncate">{acc.userName}</p>
                          <p className="text-[10px] font-mono text-[#717680] truncate">
                            {acc.userPhone || acc.userEmail || acc.userId}
                          </p>
                        </div>
                        <span
                          className={`ml-2 shrink-0 rounded px-1.5 py-0.5 text-[9px] font-semibold uppercase ${
                            acc.status === "active"
                              ? "bg-[#ecfdf3] text-[#027a48]"
                              : "bg-[#f5f5f5] text-[#717680]"
                          }`}
                        >
                          {acc.status === "active" ? `${acc.planName} (${acc.remainingDays}d)` : "No VIP"}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          )}

          <div className="space-y-1">
            <Label className="text-[11px] font-semibold">VIP Tier *</Label>
            <Select value={grantForm.planId} onValueChange={(v) => setGrantForm({ ...grantForm, planId: v })}>
              <SelectTrigger className="h-8 text-xs font-medium"><SelectValue /></SelectTrigger>
              <SelectContent>
                {plans.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name} ({p.discountPercent}% Off)
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-[11px] font-semibold">Cycle</Label>
              <Select
                value={grantForm.cycle}
                onValueChange={(v: "monthly" | "yearly") =>
                  setGrantForm({
                    ...grantForm,
                    cycle: v,
                    days: isExtend ? grantForm.days : v === "yearly" ? 365 : 30,
                  })
                }
              >
                <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="monthly">Monthly</SelectItem>
                  <SelectItem value="yearly">Annual</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-[11px] font-semibold">
                {isExtend ? "Add Extra Days (+)" : "Validity (Days)"}
              </Label>
              <Input
                type="number"
                min={1}
                value={grantForm.days}
                onChange={(e) => setGrantForm({ ...grantForm, days: Math.max(1, Number(e.target.value) || 30) })}
                className="h-8 text-xs"
              />
            </div>
          </div>

          <div className="space-y-1">
            <Label className="text-[11px] font-semibold">Reason</Label>
            <Input value={grantForm.reason} onChange={(e) => setGrantForm({ ...grantForm, reason: e.target.value })} className="h-8 text-xs" />
          </div>
        </div>

        <DialogFooter>
          <button type="button" onClick={onClose} className="inline-flex h-8 items-center rounded-md border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer">
            Cancel
          </button>
          <button
            type="button"
            disabled={!grantForm.userId.trim() || isPending}
            onClick={() =>
              onConfirm({
                userId: grantForm.userId.trim(),
                mode: grantForm.mode,
                payload: {
                  planId: grantForm.planId,
                  billingCycle: grantForm.cycle,
                  validityDays: grantForm.days,
                  reason: grantForm.reason,
                  extend: isExtend,
                },
              })
            }
            className="inline-flex h-8 items-center rounded-md bg-[#05ac5f] px-3 text-xs font-medium text-white hover:bg-[#048a4c] disabled:opacity-50 cursor-pointer"
          >
            {isPending ? "Applying..." : isExtend ? `Extend +${grantForm.days}d` : "Activate VIP"}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function RevokeMembershipDialog({
  target,
  isPending,
  onClose,
  onConfirm,
}: {
  target: { userId: string; userName: string } | null;
  isPending: boolean;
  onClose: () => void;
  onConfirm: (userId: string, reason: string) => void;
}) {
  const [reason, setReason] = useState("Admin cancellation");

  return (
    <Dialog open={Boolean(target)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-sm bg-white text-[#171717] border-[#e5e5e5]">
        <DialogHeader>
          <DialogTitle className="text-base font-semibold">Revoke Membership</DialogTitle>
          <DialogDescription className="text-xs text-[#717680]">{target?.userName}</DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5 py-2 text-xs">
          <Label className="text-[11px] font-semibold">Revocation Reason</Label>
          <Input value={reason} onChange={(e) => setReason(e.target.value)} className="h-8 text-xs" />
        </div>
        <DialogFooter>
          <button type="button" onClick={onClose} className="inline-flex h-8 items-center rounded-md border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] cursor-pointer">
            Cancel
          </button>
          <button
            type="button"
            disabled={isPending || !target}
            onClick={() => target && onConfirm(target.userId, reason.trim() || "Admin cancellation")}
            className="inline-flex h-8 items-center rounded-md bg-[#eb4137] px-3 text-xs font-medium text-white hover:bg-[#d92d20] disabled:opacity-50 cursor-pointer"
          >
            {isPending ? "Revoking..." : "Revoke VIP"}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}


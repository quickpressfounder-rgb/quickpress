import { X } from "lucide-react";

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
import type { MultiRoleReferralRule, MultiRoleType } from "../../api/coupons";

export type ReferralRuleFormState = {
  id?: string;
  role: MultiRoleType;
  city: string;
  referrerReward: number;
  targetOrdersCount: number;
  minOrderValue: number;
  headline: string;
  subheadline: string;
  enabled: boolean;
};

export function ReferralRuleDialog({
  open,
  ruleForm,
  setRuleForm,
  availableCities,
  isPending,
  onClose,
  onSubmit,
}: {
  open: boolean;
  ruleForm: ReferralRuleFormState;
  setRuleForm: React.Dispatch<React.SetStateAction<ReferralRuleFormState>>;
  availableCities: string[];
  isPending: boolean;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
}) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-lg rounded-xl bg-white p-5 shadow-xl border border-[#e5e5e5] space-y-4">
        <div className="flex items-center justify-between border-b border-[#e5e5e5] pb-3">
          <div>
            <h3 className="text-base font-semibold text-[#171717]">
              {ruleForm.id ? "Edit Referral Rule" : "Create City Referral Rule"}
            </h3>
            <p className="text-xs text-[#717680]">
              Set payout reward amount and order completion milestone.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="size-7 rounded-md text-[#717680] hover:text-[#171717] hover:bg-[#fafafa] flex items-center justify-center cursor-pointer"
          >
            <X className="size-4" />
          </button>
        </div>

        <form onSubmit={onSubmit} className="space-y-3.5 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-[11px] font-semibold text-[#171717]">Target Role</Label>
              <select
                value={ruleForm.role}
                onChange={(e) => setRuleForm({ ...ruleForm, role: e.target.value as MultiRoleType })}
                className="w-full h-8 rounded-md border border-[#d5d7da] bg-white px-2.5 text-xs font-medium text-[#171717]"
              >
                <option value="partner">Partner (Laundromat)</option>
                <option value="rider">Rider (Captain)</option>
                <option value="customer">Customer (User)</option>
              </select>
            </div>

            <div className="space-y-1">
              <Label className="text-[11px] font-semibold text-[#171717]">City Scope</Label>
              <select
                value={ruleForm.city}
                onChange={(e) => setRuleForm({ ...ruleForm, city: e.target.value })}
                className="w-full h-8 rounded-md border border-[#d5d7da] bg-white px-2.5 text-xs font-medium text-[#171717]"
              >
                {availableCities.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1">
              <Label className="text-[11px] font-semibold text-[#171717]">Reward (₹)</Label>
              <Input
                type="number"
                min="0"
                step="50"
                value={ruleForm.referrerReward}
                onChange={(e) => setRuleForm({ ...ruleForm, referrerReward: Number(e.target.value) })}
                className="h-8 text-xs font-semibold"
                required
              />
            </div>

            <div className="space-y-1">
              <Label className="text-[11px] font-semibold text-[#171717]">Target Orders</Label>
              <Input
                type="number"
                min="1"
                step="1"
                value={ruleForm.targetOrdersCount}
                onChange={(e) => setRuleForm({ ...ruleForm, targetOrdersCount: Number(e.target.value) })}
                className="h-8 text-xs font-semibold"
                required
              />
            </div>

            <div className="space-y-1">
              <Label className="text-[11px] font-semibold text-[#171717]">Min Order (₹)</Label>
              <Input
                type="number"
                min="0"
                value={ruleForm.minOrderValue}
                onChange={(e) => setRuleForm({ ...ruleForm, minOrderValue: Number(e.target.value) })}
                className="h-8 text-xs"
              />
            </div>
          </div>

          <div className="space-y-1">
            <Label className="text-[11px] font-semibold text-[#171717]">Headline</Label>
            <Input
              type="text"
              value={ruleForm.headline}
              onChange={(e) => setRuleForm({ ...ruleForm, headline: e.target.value })}
              placeholder="Refer a Partner & Earn ₹500"
              className="h-8 text-xs"
              required
            />
          </div>

          <div className="space-y-1">
            <Label className="text-[11px] font-semibold text-[#171717]">Subheadline & Conditions</Label>
            <Input
              type="text"
              value={ruleForm.subheadline}
              onChange={(e) => setRuleForm({ ...ruleForm, subheadline: e.target.value })}
              placeholder="Unlocked after completing 10 delivered orders"
              className="h-8 text-xs"
              required
            />
          </div>

          <label className="flex items-center gap-2 pt-1 cursor-pointer">
            <input
              type="checkbox"
              checked={ruleForm.enabled}
              onChange={(e) => setRuleForm({ ...ruleForm, enabled: e.target.checked })}
              className="size-4 accent-[#286cf0]"
            />
            <span className="text-xs font-medium text-[#171717]">Rule enabled for this city</span>
          </label>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#e5e5e5]">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-8 items-center rounded-md border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isPending}
              className="inline-flex h-8 items-center rounded-md bg-[#286cf0] px-3 text-xs font-medium text-white hover:bg-[#1e5cd4] disabled:opacity-50 cursor-pointer"
            >
              {isPending ? "Saving..." : "Save Rule"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function DeleteReferralRuleDialog({
  rule,
  isPending,
  onClose,
  onConfirm,
}: {
  rule: MultiRoleReferralRule | null;
  isPending: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <Dialog open={Boolean(rule)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-sm bg-white text-[#171717] border-[#e5e5e5]">
        <DialogHeader>
          <DialogTitle className="text-base font-semibold">Delete Referral Rule?</DialogTitle>
          <DialogDescription className="text-xs text-[#717680]">
            Remove payout rule for {rule?.role.toUpperCase()} ({rule?.city})?
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 items-center rounded-md border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isPending}
            onClick={onConfirm}
            className="inline-flex h-8 items-center rounded-md bg-[#eb4137] px-3 text-xs font-medium text-white hover:bg-[#d92d20] disabled:opacity-50 cursor-pointer"
          >
            {isPending ? "Deleting..." : "Delete Rule"}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}


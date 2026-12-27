import { useState } from "react";
import { Award, MessageSquare, Shield, ShieldCheck, Wallet } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import { Textarea } from "@/shared/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/dialog";
import {
  adjustCrmLoyalty,
  adjustCrmWallet,
  reviewCrmKyc,
  sendCrmCommunication,
  updateCrmStatus,
  type CrmEntityType,
} from "../../api/crm";

export function CrmInterventionDialogs({
  entityType,
  entityId,
  entityName,
  liveWalletBalance,
  liveLoyaltyPoints,
  activeModal,
  onClose,
  onUpdated,
}: {
  entityType: CrmEntityType;
  entityId: string;
  entityName: string;
  liveWalletBalance: number;
  liveLoyaltyPoints: number;
  activeModal: null | "wallet" | "loyalty" | "comm" | "status" | "kyc";
  onClose: () => void;
  onUpdated: () => void;
}) {
  const [walletType, setWalletType] = useState<"credit" | "debit">("credit");
  const [walletAmount, setWalletAmount] = useState<number>(50);
  const [walletReason, setWalletReason] = useState("Goodwill adjustment via CRM");

  const [loyaltyDelta, setLoyaltyDelta] = useState<number>(100);
  const [loyaltyReason, setLoyaltyReason] = useState("Loyalty milestone bonus");

  const [commChannel, setCommChannel] = useState<"whatsapp" | "push" | "coupon">("whatsapp");
  const [pushTitle, setPushTitle] = useState("Update from QuickPress");
  const [commMsg, setCommMsg] = useState("");
  const [selectedCoupon, setSelectedCoupon] = useState("VIP20");

  const [statusChoice, setStatusChoice] = useState("Active");
  const [statusReason, setStatusReason] = useState("");

  const [kycDecision, setKycDecision] = useState<"verified" | "rejected">("verified");
  const [kycReason, setKycReason] = useState("");

  const [submitting, setSubmitting] = useState(false);

  const handleWallet = async () => {
    if (walletAmount <= 0) {
      toast.error("Enter a positive amount.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await adjustCrmWallet({
        entityType,
        entityId,
        amount: walletAmount,
        type: walletType,
        reason: walletReason.trim() || "Admin CRM Adjustment",
      });
      toast.success(`Wallet updated! New balance: ₹${res.newBalance}`);
      onUpdated();
      onClose();
    } catch (e: any) {
      toast.error(e?.message || "Wallet update failed.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleLoyalty = async () => {
    if (!loyaltyDelta) {
      toast.error("Enter non-zero points.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await adjustCrmLoyalty({
        entityId,
        points: loyaltyDelta,
        reason: loyaltyReason.trim() || "CRM Loyalty Adjust",
      });
      toast.success(`Loyalty updated to ${res.newPoints} pts (${res.level})`);
      onUpdated();
      onClose();
    } catch (e: any) {
      toast.error(e?.message || "Loyalty update failed.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleComm = async () => {
    setSubmitting(true);
    try {
      const res = await sendCrmCommunication({
        entityType,
        entityId,
        channel: commChannel === "coupon" ? "sms" : commChannel,
        title:
          commChannel === "coupon"
            ? `Promo Coupon ${selectedCoupon}`
            : pushTitle || "QuickPress Update",
        message:
          commMsg.trim() ||
          (commChannel === "coupon"
            ? `Enjoy promo code ${selectedCoupon} on your next QuickPress order!`
            : `Hello ${entityName}, thank you for using QuickPress.`),
        ...(commChannel === "coupon" ? { couponCode: selectedCoupon } : {}),
      });
      if (res.deliveryStatus === "failed") {
        toast.error(res.error || "Dispatch failed.");
      } else {
        toast.success("Outreach dispatched and logged to Timeline!");
        onUpdated();
        onClose();
      }
    } catch (e: any) {
      toast.error(e?.message || "Failed to dispatch outreach.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleStatus = async () => {
    setSubmitting(true);
    try {
      await updateCrmStatus({
        entityType,
        entityId,
        status: statusChoice.toLowerCase(),
        reason: statusReason.trim() || `Account set to ${statusChoice} via CRM`,
      });
      toast.success(`Status updated to ${statusChoice} across platform.`);
      onUpdated();
      onClose();
    } catch (e: any) {
      toast.error(e?.message || "Status update failed.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleKyc = async () => {
    if (kycDecision === "rejected" && !kycReason.trim()) {
      toast.error("Please enter a rejection reason for the applicant.");
      return;
    }
    setSubmitting(true);
    try {
      const trimmed = kycReason.trim();
      await reviewCrmKyc(entityType, entityId, {
        decision: kycDecision,
        ...(trimmed
          ? { reason: trimmed }
          : kycDecision === "verified"
          ? { reason: "Verified in CRM 360" }
          : {}),
      });
      toast.success(`KYC marked as ${kycDecision.toUpperCase()} across app & directory.`);
      onUpdated();
      onClose();
    } catch (e: any) {
      toast.error(e?.message || "KYC review failed.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <Dialog open={activeModal === "wallet"} onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="max-w-md bg-background border border-border">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-black">
              <Wallet className="size-4 text-primary" /> Adjust Wallet Balance
            </DialogTitle>
            <DialogDescription className="text-xs">
              Syncs `user_wallets`, `{entityType}_wallets`, and wallet ledger for {entityName}.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-xs py-1">
            <div className="flex items-center justify-between rounded-xl border border-border bg-card p-3">
              <span className="font-bold text-muted-foreground">Current Balance</span>
              <span className="text-base font-black tabular-nums">₹{liveWalletBalance.toLocaleString("en-IN")}</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setWalletType("credit")}
                className={`h-9 rounded-xl font-bold border cursor-pointer ${
                  walletType === "credit" ? "bg-primary text-primary-foreground border-primary" : "bg-card border-border"
                }`}
              >
                Credit (+)
              </button>
              <button
                type="button"
                onClick={() => setWalletType("debit")}
                className={`h-9 rounded-xl font-bold border cursor-pointer ${
                  walletType === "debit" ? "bg-destructive text-destructive-foreground border-destructive" : "bg-card border-border"
                }`}
              >
                Debit (-)
              </button>
            </div>
            <Input
              type="number"
              min="1"
              value={walletAmount}
              onChange={(e) => setWalletAmount(Number(e.target.value))}
              placeholder="Amount ₹"
            />
            <Input
              value={walletReason}
              onChange={(e) => setWalletReason(e.target.value)}
              placeholder="Adjustment reason..."
            />
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={onClose} disabled={submitting}>Cancel</Button>
            <Button size="sm" onClick={handleWallet} disabled={submitting}>
              {submitting ? "Applying..." : `Confirm ${walletType.toUpperCase()} ₹${walletAmount}`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={activeModal === "loyalty"} onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="max-w-md bg-background border border-border">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-black">
              <Award className="size-4 text-primary" /> Adjust Loyalty Points
            </DialogTitle>
            <DialogDescription className="text-xs">
              Current points: <strong>{liveLoyaltyPoints}</strong>
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-xs py-1">
            <Input
              type="number"
              value={loyaltyDelta}
              onChange={(e) => setLoyaltyDelta(Number(e.target.value))}
              placeholder="Points (+ or -)"
            />
            <Input
              value={loyaltyReason}
              onChange={(e) => setLoyaltyReason(e.target.value)}
              placeholder="Reason..."
            />
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={onClose} disabled={submitting}>Cancel</Button>
            <Button size="sm" onClick={handleLoyalty} disabled={submitting}>
              {submitting ? "Saving..." : "Update Points"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={activeModal === "comm"} onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="max-w-md bg-background border border-border">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-black">
              <MessageSquare className="size-4 text-primary" /> Direct Outreach
            </DialogTitle>
            <DialogDescription className="text-xs">
              Dispatch WhatsApp, Push, or Coupon to {entityName}.
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-border bg-card p-1 text-xs">
            {(["whatsapp", "push", "coupon"] as const).map((ch) => (
              <button
                key={ch}
                type="button"
                onClick={() => setCommChannel(ch)}
                className={`h-8 rounded-lg font-bold capitalize cursor-pointer ${
                  commChannel === ch ? "bg-primary text-primary-foreground" : "text-muted-foreground"
                }`}
              >
                {ch}
              </button>
            ))}
          </div>
          <div className="space-y-3 text-xs py-1">
            {commChannel === "push" && (
              <Input value={pushTitle} onChange={(e) => setPushTitle(e.target.value)} placeholder="Push title" />
            )}
            {commChannel === "coupon" && (
              <select
                value={selectedCoupon}
                onChange={(e) => setSelectedCoupon(e.target.value)}
                className="h-9 w-full rounded-xl border border-input bg-background px-3 font-bold"
              >
                <option value="VIP20">VIP20 — 20% Off</option>
                <option value="WELCOME50">WELCOME50 — ₹50 Off</option>
                <option value="SORRY50">SORRY50 — ₹50 Apology</option>
              </select>
            )}
            <Textarea
              rows={3}
              value={commMsg}
              onChange={(e) => setCommMsg(e.target.value)}
              placeholder={`Message to ${entityName}...`}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={onClose} disabled={submitting}>Cancel</Button>
            <Button size="sm" onClick={handleComm} disabled={submitting}>
              {submitting ? "Sending..." : "Send Now"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={activeModal === "status"} onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="max-w-md bg-background border border-border">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-black">
              <Shield className="size-4 text-primary" /> Global Account Status
            </DialogTitle>
            <DialogDescription className="text-xs">
              Updates login access, Store visibility, and Captain dispatch state immediately.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-xs py-1">
            <div className="grid grid-cols-3 gap-2">
              {["Active", "Suspended", "Blocked"].map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setStatusChoice(s)}
                  className={`h-9 rounded-xl font-bold border cursor-pointer ${
                    statusChoice === s ? "bg-primary text-primary-foreground border-primary" : "bg-card border-border"
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
            <Textarea
              rows={3}
              value={statusReason}
              onChange={(e) => setStatusReason(e.target.value)}
              placeholder="Audit reason for status transition..."
            />
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={onClose} disabled={submitting}>Cancel</Button>
            <Button size="sm" onClick={handleStatus} disabled={submitting}>
              {submitting ? "Updating..." : `Set ${statusChoice}`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={activeModal === "kyc"} onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="max-w-md bg-background border border-border">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-black">
              <ShieldCheck className="size-4 text-primary" /> KYC Review Decision
            </DialogTitle>
            <DialogDescription className="text-xs">
              Approving unlocks orders/dispatch immediately; rejecting pushes reason to the mobile app.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-xs py-1">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setKycDecision("verified")}
                className={`h-9 rounded-xl font-bold border cursor-pointer ${
                  kycDecision === "verified" ? "bg-primary text-primary-foreground border-primary" : "bg-card border-border"
                }`}
              >
                Verify &amp; Approve
              </button>
              <button
                type="button"
                onClick={() => setKycDecision("rejected")}
                className={`h-9 rounded-xl font-bold border cursor-pointer ${
                  kycDecision === "rejected" ? "bg-destructive text-destructive-foreground border-destructive" : "bg-card border-border"
                }`}
              >
                Reject KYC
              </button>
            </div>
            <Textarea
              rows={3}
              value={kycReason}
              onChange={(e) => setKycReason(e.target.value)}
              placeholder="Verification note or rejection instructions..."
            />
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={onClose} disabled={submitting}>Cancel</Button>
            <Button size="sm" onClick={handleKyc} disabled={submitting}>
              {submitting ? "Saving..." : kycDecision === "verified" ? "Approve KYC" : "Reject KYC"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}


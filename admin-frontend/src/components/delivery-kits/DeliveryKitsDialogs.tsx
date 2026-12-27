import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Check,
  Copy,
  ExternalLink,
  IndianRupee,
  Loader2,
  MessageSquare,
  Package,
  Plus,
  Send,
  Settings2,
  Trash2,
  Truck,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/shared/ui/button";
import { Checkbox } from "@/shared/ui/checkbox";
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
  createManualDeliveryKitOrder,
  recordDeliveryKitPayment,
  sendDeliveryKitWhatsapp,
  updateDeliveryKitPricing,
  updateDeliveryKitStatus,
  type AdminDeliveryKitOrder,
  type DeliveryKitPricingConfig,
} from "../../api/delivery-kits";
import {
  copyTextSafely,
  formatKitInr,
  formatKitStatusLabel,
  KIT_FULFILLMENT_STATUSES,
  openDirectWhatsApp,
} from "../../lib/delivery-kits-kpis";

/* ============================================================================
   1. KIT STATUS & COURIER UPDATE DIALOG
   ============================================================================ */
export function KitStatusUpdateDialog({
  kit,
  open,
  onClose,
}: {
  kit: AdminDeliveryKitOrder;
  open: boolean;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [status, setStatus] = useState(kit.normalizedStatus || kit.fulfillment?.status || "PENDING_DISPATCH");
  const [courierName, setCourierName] = useState(kit.fulfillment?.courierName || "DTDC Express");
  const [trackingNumber, setTrackingNumber] = useState(kit.fulfillment?.trackingNumber || "");
  const [deliveredBy, setDeliveredBy] = useState(kit.fulfillment?.deliveredBy || "Hub Operations Manager");
  const [notes, setNotes] = useState(kit.fulfillment?.notes || "");

  useEffect(() => {
    if (!open) return;
    setStatus(kit.normalizedStatus || kit.fulfillment?.status || "PENDING_DISPATCH");
    setCourierName(
      kit.fulfillment?.courierName ||
        (kit.deliveryPreference === "hub_pickup" ? "Direct Hub Handover" : "DTDC Express")
    );
    setTrackingNumber(kit.fulfillment?.trackingNumber || "");
    setDeliveredBy(kit.fulfillment?.deliveredBy || "Hub Operations Manager");
    setNotes(kit.fulfillment?.notes || "");
  }, [open, kit]);

  const mut = useMutation({
    mutationFn: () =>
      updateDeliveryKitStatus(kit._id || kit.id, {
        status,
        courierName: courierName.trim(),
        trackingNumber: trackingNumber.trim(),
        deliveredBy: deliveredBy.trim(),
        notes: notes.trim(),
      }),
    onSuccess: () => {
      toast.success(`Kit status updated to ${formatKitStatusLabel(status)}`);
      void qc.invalidateQueries({ queryKey: ["admin", "delivery-kits"] });
      void qc.invalidateQueries({ queryKey: ["admin", "riders"] });
      onClose();
    },
    onError: (err: any) => toast.error(err?.message || "Failed to update kit status."),
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md bg-white text-[#171717] border-[#e5e5e5]">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold flex items-center gap-1.5">
            <Truck className="size-4 text-[#286cf0]" />
            Update Delivery Kit Status
          </DialogTitle>
          <DialogDescription className="text-xs text-[#717680]">
            Update fulfillment status &amp; courier tracking for{" "}
            <strong>{kit.riderName}</strong> ({kit.riderPhone}).
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 text-xs">
          <div>
            <Label className="text-[11px] font-medium mb-1 block">Fulfillment Status</Label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="h-9 w-full rounded-lg border border-[#d5d7da] bg-white px-2.5 text-xs font-medium text-[#171717]"
            >
              {KIT_FULFILLMENT_STATUSES.map((st) => (
                <option key={st.value} value={st.value}>
                  {st.label}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <Label className="text-[11px] font-medium mb-1 block">Courier / Handover Mode</Label>
              <Input
                value={courierName}
                onChange={(e) => setCourierName(e.target.value)}
                placeholder="DTDC Express / Hub Handover"
                className="h-8 text-xs"
              />
            </div>
            <div>
              <Label className="text-[11px] font-medium mb-1 block">Tracking / Challan ID</Label>
              <Input
                value={trackingNumber}
                onChange={(e) => setTrackingNumber(e.target.value)}
                placeholder="e.g. DTDC-902831"
                className="h-8 text-xs font-mono"
              />
            </div>
          </div>

          {status === "DELIVERED" ? (
            <div>
              <Label className="text-[11px] font-medium mb-1 block">Handed Over / Verified By</Label>
              <Input
                value={deliveredBy}
                onChange={(e) => setDeliveredBy(e.target.value)}
                className="h-8 text-xs"
              />
            </div>
          ) : null}

          <div>
            <Label className="text-[11px] font-medium mb-1 block">Remarks / Audit Note</Label>
            <Textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Packaging, handover or status change remarks..."
              className="text-xs"
            />
          </div>
        </div>

        <DialogFooter>
          <Button size="sm" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            size="sm"
            disabled={mut.isPending}
            onClick={() => mut.mutate()}
            className="bg-[#286cf0] hover:bg-[#1f56c0] text-white"
          >
            {mut.isPending ? "Updating..." : "Save Status"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ============================================================================
   2. COLLECT WEEKLY EMI / KIT BALANCE PAYMENT DIALOG
   ============================================================================ */
export function KitPaymentEmiDialog({
  kit,
  open,
  onClose,
}: {
  kit: AdminDeliveryKitOrder;
  open: boolean;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const rem = Number(kit.pricing?.remainingBalance || 0);
  const weekly = Number(kit.pricing?.installmentWeeklyDeduction || 0);
  const suggestedAmt = rem > 0 ? Math.min(rem, weekly > 0 ? weekly : rem) : 0;

  const [amount, setAmount] = useState(String(suggestedAmt || ""));
  const [mode, setMode] = useState<"cash" | "upi" | "wallet_deduction" | "razorpay" | "bank">("upi");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [sendWhatsapp, setSendWhatsapp] = useState(true);

  useEffect(() => {
    if (!open) return;
    setAmount(String(suggestedAmt || ""));
    setMode("upi");
    setReference("");
    setNote(
      kit.pricing?.paymentType === "PART_PAYMENT"
        ? `Weekly EMI Installment ${(kit.paidInstallmentsCount || 0) + 1}`
        : "Kit Balance Settlement"
    );
    setSendWhatsapp(true);
  }, [open, kit, suggestedAmt]);

  const mut = useMutation({
    mutationFn: () => {
      const val = Math.abs(parseFloat(amount) || 0);
      if (val <= 0) throw new Error("Enter valid positive collection amount");
      return recordDeliveryKitPayment(kit._id || kit.id, {
        amount: val,
        mode,
        reference: reference.trim(),
        note: note.trim(),
        sendWhatsapp,
      });
    },
    onSuccess: (res) => {
      toast.success(res.message);
      void qc.invalidateQueries({ queryKey: ["admin", "delivery-kits"] });
      void qc.invalidateQueries({ queryKey: ["admin", "riders"] });
      onClose();
    },
    onError: (err: any) => toast.error(err?.message || "Failed to record kit payment."),
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md bg-white text-[#171717] border-[#e5e5e5]">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold flex items-center gap-1.5">
            <IndianRupee className="size-4 text-[#00a85b]" />
            Collect EMI / Kit Payment
          </DialogTitle>
          <DialogDescription className="text-xs text-[#717680]">
            Record installment or remaining balance for <strong>{kit.riderName}</strong>.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 text-xs">
          <div className="grid grid-cols-3 gap-2 rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-2.5 tabular-nums">
            <div>
              <p className="text-[10px] text-[#717680]">Kit Total</p>
              <p className="font-semibold text-[#171717]">{formatKitInr(kit.pricing?.totalKitPrice || 0)}</p>
            </div>
            <div>
              <p className="text-[10px] text-[#717680]">Received</p>
              <p className="font-semibold text-[#00a85b]">{formatKitInr(kit.pricing?.amountPaid || 0)}</p>
            </div>
            <div>
              <p className="text-[10px] text-[#717680]">Receivable</p>
              <p className="font-semibold text-[#eb4137]">{formatKitInr(rem)}</p>
            </div>
          </div>

          {rem > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {weekly > 0 && weekly < rem ? (
                <button
                  type="button"
                  onClick={() => setAmount(String(weekly))}
                  className="rounded-md border border-[#e5e5e5] bg-[#fafafa] px-2.5 py-1 text-[11px] font-medium hover:border-[#286cf0] cursor-pointer"
                >
                  1 Week EMI ({formatKitInr(weekly)})
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => setAmount(String(rem))}
                className="rounded-md border border-[#e5e5e5] bg-[#fafafa] px-2.5 py-1 text-[11px] font-medium hover:border-[#286cf0] cursor-pointer"
              >
                Full Remaining ({formatKitInr(rem)})
              </button>
            </div>
          ) : null}

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <Label className="text-[11px] font-medium mb-1 block">Amount Collected (INR)</Label>
              <Input
                type="number"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="h-8 text-xs tabular-nums"
              />
            </div>
            <div>
              <Label className="text-[11px] font-medium mb-1 block">Payment Mode</Label>
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value as any)}
                className="h-8 w-full rounded-lg border border-[#d5d7da] bg-white px-2 text-xs font-medium"
              >
                <option value="upi">UPI Transfer</option>
                <option value="cash">Cash at Hub</option>
                <option value="wallet_deduction">Deduct Rider Wallet</option>
                <option value="razorpay">Razorpay Link</option>
                <option value="bank">Bank NEFT / IMPS</option>
              </select>
            </div>
          </div>

          <div>
            <Label className="text-[11px] font-medium mb-1 block">UTR / Receipt Ref (Optional)</Label>
            <Input
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              placeholder="UTR number or receipt ID"
              className="h-8 text-xs font-mono"
            />
          </div>

          <div>
            <Label className="text-[11px] font-medium mb-1 block">Collection Note</Label>
            <Input value={note} onChange={(e) => setNote(e.target.value)} className="h-8 text-xs" />
          </div>

          <label className="flex items-center gap-2 rounded-lg border border-[#e5e5e5] px-3 py-2 cursor-pointer">
            <Checkbox checked={sendWhatsapp} onCheckedChange={(c) => setSendWhatsapp(Boolean(c))} />
            <span className="text-xs font-medium text-[#171717]">
              Send WhatsApp EMI receipt to rider automatically
            </span>
          </label>
        </div>

        <DialogFooter>
          <Button size="sm" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            size="sm"
            disabled={mut.isPending}
            onClick={() => mut.mutate()}
            className="bg-[#00a85b] hover:bg-[#008f4d] text-white"
          >
            {mut.isPending ? "Recording..." : "Confirm Collection"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ============================================================================
   3. WHATSAPP QUICK SEND & MESSAGE COMPOSER DIALOG
   ============================================================================ */
export function KitWhatsappDialog({
  kit,
  open,
  onClose,
}: {
  kit: AdminDeliveryKitOrder;
  open: boolean;
  onClose: () => void;
}) {
  const [message, setMessage] = useState(kit.whatsappDefaultText || "");
  const [copiedMsg, setCopiedMsg] = useState(false);

  useEffect(() => {
    if (open) {
      setMessage(kit.whatsappDefaultText || "");
      setCopiedMsg(false);
    }
  }, [open, kit]);

  const sendMut = useMutation({
    mutationFn: () =>
      sendDeliveryKitWhatsapp(kit._id || kit.id, {
        message: message.trim(),
        title: "QuickPress Delivery Kit Update",
      }),
    onSuccess: (res) => {
      toast.success(`WhatsApp message queued for +91${res.phone}`);
      onClose();
    },
    onError: (err: any) => toast.error(err?.message || "Failed to dispatch WhatsApp message."),
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md bg-white text-[#171717] border-[#e5e5e5]">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold flex items-center gap-1.5">
            <MessageSquare className="size-4 text-[#00a85b]" />
            WhatsApp Captain ({kit.riderName})
          </DialogTitle>
          <DialogDescription className="text-xs text-[#717680]">
            Mobile: <strong>{kit.riderPhone}</strong> · Pre-filled with tracking &amp; EMI balance.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 text-xs">
          <div>
            <Label className="text-[11px] font-medium mb-1 block">WhatsApp Message Text</Label>
            <Textarea
              rows={5}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="text-xs"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                const ok = await copyTextSafely(message);
                if (ok) {
                  setCopiedMsg(true);
                  toast.success("Message copied to clipboard");
                  setTimeout(() => setCopiedMsg(false), 2000);
                }
              }}
              className="inline-flex items-center gap-1 rounded-md border border-[#d5d7da] bg-white px-2.5 py-1.5 text-[11px] font-medium hover:bg-[#fafafa] cursor-pointer"
            >
              {copiedMsg ? <Check className="size-3 text-[#00a85b]" /> : <Copy className="size-3" />}
              Copy Message
            </button>
            <button
              type="button"
              onClick={() => {
                if (!openDirectWhatsApp(kit.riderPhone, message)) {
                  toast.error("Valid 10-digit mobile number required.");
                }
              }}
              className="inline-flex items-center gap-1 rounded-md border border-[#00a85b] bg-[#00a85b]/10 px-2.5 py-1.5 text-[11px] font-semibold text-[#00a85b] hover:bg-[#00a85b]/20 cursor-pointer"
            >
              <ExternalLink className="size-3" />
              Open WhatsApp Chat (wa.me)
            </button>
          </div>
        </div>

        <DialogFooter>
          <Button size="sm" variant="outline" onClick={onClose}>
            Close
          </Button>
          <Button
            size="sm"
            disabled={!message.trim() || sendMut.isPending}
            onClick={() => sendMut.mutate()}
            className="bg-[#00a85b] hover:bg-[#008f4d] text-white"
          >
            <Send className="size-3.5 mr-1.5" />
            {sendMut.isPending ? "Sending..." : "Send via QuickPress WhatsApp"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ============================================================================
   4. KIT DETAILS + SHIPPING ADDRESS COPY + EMI WEEKLY BREAKDOWN MODAL
   ============================================================================ */
export function KitDetailsDialog({
  kit,
  open,
  onClose,
  onOpenStatus,
  onOpenPayment,
  onOpenWhatsapp,
}: {
  kit: AdminDeliveryKitOrder;
  open: boolean;
  onClose: () => void;
  onOpenStatus: () => void;
  onOpenPayment: () => void;
  onOpenWhatsapp: () => void;
}) {
  const [copiedAddr, setCopiedAddr] = useState(false);
  const fullAddr = kit.formattedAddress || kit.city;

  const handleCopyAddress = async () => {
    const ok = await copyTextSafely(fullAddr);
    if (ok) {
      setCopiedAddr(true);
      toast.success("Delivery address copied!");
      setTimeout(() => setCopiedAddr(false), 2000);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg max-h-[88vh] overflow-y-auto bg-white text-[#171717] border-[#e5e5e5]">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold flex items-center gap-1.5">
            <Package className="size-4 text-[#286cf0]" />
            Kit Order Details — {kit.riderName}
          </DialogTitle>
          <DialogDescription className="text-xs font-mono text-[#717680]">
            {kit.id} · {kit.captainCode || kit.riderId} · {kit.riderPhone}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 text-xs">
          {/* Shipping Address Box with 1-Click Copy */}
          <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-[#717680]">
                Delivery Address ({kit.deliveryPreference === "hub_pickup" ? "Hub Pickup" : "Courier Home Delivery"})
              </span>
              <button
                type="button"
                onClick={handleCopyAddress}
                className="inline-flex items-center gap-1 rounded-md border border-[#d5d7da] bg-white px-2 py-1 text-[11px] font-medium text-[#171717] hover:bg-[#f5f5f5] cursor-pointer"
              >
                {copiedAddr ? <Check className="size-3 text-[#00a85b]" /> : <Copy className="size-3" />}
                {copiedAddr ? "Copied" : "Copy Address"}
              </button>
            </div>
            <p className="font-medium text-[#171717] leading-relaxed">{fullAddr}</p>
          </div>

          {/* Pricing Summary */}
          <div className="grid grid-cols-3 gap-2.5 rounded-lg border border-[#e5e5e5] bg-white p-3 tabular-nums">
            <div>
              <p className="text-[10px] text-[#717680]">Total Kit Amount</p>
              <p className="text-sm font-bold text-[#171717]">
                {formatKitInr(kit.pricing?.totalKitPrice || 0)}
              </p>
            </div>
            <div>
              <p className="text-[10px] text-[#717680]">Received So Far</p>
              <p className="text-sm font-bold text-[#00a85b]">
                {formatKitInr(kit.pricing?.amountPaid || 0)}
              </p>
            </div>
            <div>
              <p className="text-[10px] text-[#717680]">Receivable Balance</p>
              <p className="text-sm font-bold text-[#eb4137]">
                {formatKitInr(kit.pricing?.remainingBalance || 0)}
              </p>
            </div>
          </div>

          {/* Weekly EMI Schedule */}
          {(kit.emiSchedule || []).length > 0 ? (
            <div className="rounded-lg border border-[#e5e5e5] bg-white p-3 space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-semibold text-[#171717]">
                  Weekly EMI Schedule ({kit.paidInstallmentsCount || 0}/{kit.totalInstallmentsCount || 0} Paid)
                </p>
                <span className="text-[11px] font-semibold text-[#286cf0]">
                  {formatKitInr(kit.pricing?.installmentWeeklyDeduction || 0)}/week
                </span>
              </div>
              <div className="space-y-1.5">
                {kit.emiSchedule!.map((inst) => (
                  <div
                    key={inst.weekNumber}
                    className="flex items-center justify-between rounded-md border border-[#e5e5e5] bg-[#fafafa] px-2.5 py-1.5"
                  >
                    <div>
                      <span className="font-semibold text-[#171717]">Week {inst.weekNumber}</span>
                      <span className="text-[#717680] ml-2">Due {inst.dueDate}</span>
                    </div>
                    <div className="flex items-center gap-2 tabular-nums">
                      <span className="font-semibold">{formatKitInr(inst.amount)}</span>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                          inst.status === "PAID"
                            ? "bg-[#00a85b]/15 text-[#00a85b]"
                            : inst.status === "OVERDUE"
                            ? "bg-[#eb4137]/15 text-[#eb4137]"
                            : inst.status === "DUE_THIS_WEEK"
                            ? "bg-[#f59e0b]/20 text-amber-800"
                            : "bg-slate-200 text-slate-700"
                        }`}
                      >
                        {inst.status.replace(/_/g, " ")}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {/* Payment & Status History */}
          {(kit.paymentHistory || []).length > 0 ? (
            <div className="rounded-lg border border-[#e5e5e5] bg-white p-3 space-y-1.5">
              <p className="text-[11px] font-semibold text-[#171717]">Payment Ledger</p>
              {kit.paymentHistory!.map((ph) => (
                <div key={ph.id} className="flex items-center justify-between text-[11px] border-t border-[#e5e5e5] pt-1.5">
                  <div>
                    <p className="font-medium text-[#171717]">{ph.note || ph.mode}</p>
                    <p className="text-[10px] text-[#717680]">{ph.collectedBy} · {ph.mode.toUpperCase()}</p>
                  </div>
                  <span className="font-semibold text-[#00a85b]">+{formatKitInr(ph.amount)}</span>
                </div>
              ))}
            </div>
          ) : null}
        </div>

        <DialogFooter className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={onOpenWhatsapp}>
            <MessageSquare className="size-3.5 mr-1 text-[#00a85b]" /> WhatsApp
          </Button>
          {Number(kit.pricing?.remainingBalance || 0) > 0 ? (
            <Button size="sm" variant="outline" onClick={onOpenPayment}>
              <IndianRupee className="size-3.5 mr-1 text-[#00a85b]" /> Collect EMI
            </Button>
          ) : null}
          <Button size="sm" onClick={onOpenStatus} className="bg-[#286cf0] text-white">
            <Truck className="size-3.5 mr-1" /> Update Status
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ============================================================================
   5. KIT RATE & EMI POLICY EDITOR DIALOG (SYNCS LIVE TO RIDER APP)
   ============================================================================ */
export function KitRatesConfigDialog({
  pricing,
  open,
  onClose,
}: {
  pricing: DeliveryKitPricingConfig | undefined;
  open: boolean;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [enabled, setEnabled] = useState(true);
  const [mandatory, setMandatory] = useState(true);
  const [std, setStd] = useState({
    id: "kit_standard",
    name: "Standard Captain Starter Kit",
    totalPrice: "999",
    allowPartPayment: true,
    partPaymentTotalPrice: "1200",
    partPaymentUpfront: "300",
    deductionWeekly: "300",
    deductionWeeks: "3",
    active: true,
  });
  const [pro, setPro] = useState({
    id: "kit_pro",
    name: "Pro All-Weather Armor Kit",
    totalPrice: "1499",
    allowPartPayment: true,
    partPaymentTotalPrice: "1800",
    partPaymentUpfront: "450",
    deductionWeekly: "450",
    deductionWeeks: "3",
    active: true,
  });
  const [items, setItems] = useState<string[]>([]);
  const [newItem, setNewItem] = useState("");

  useEffect(() => {
    if (!open || !pricing) return;
    setEnabled(pricing.enabled);
    setMandatory(pricing.mandatoryForOnboarding);
    setStd({
      id: pricing.standardKit.id || "kit_standard",
      name: pricing.standardKit.name || "Standard Captain Starter Kit",
      totalPrice: String(pricing.standardKit.totalPrice ?? 999),
      allowPartPayment: pricing.standardKit.allowPartPayment ?? true,
      partPaymentTotalPrice: String(pricing.standardKit.partPaymentTotalPrice ?? 1200),
      partPaymentUpfront: String(pricing.standardKit.partPaymentUpfront ?? 300),
      deductionWeekly: String(pricing.standardKit.deductionWeekly ?? 300),
      deductionWeeks: String(pricing.standardKit.deductionWeeks ?? 3),
      active: pricing.standardKit.active ?? true,
    });
    setPro({
      id: pricing.proKit.id || "kit_pro",
      name: pricing.proKit.name || "Pro All-Weather Armor Kit",
      totalPrice: String(pricing.proKit.totalPrice ?? 1499),
      allowPartPayment: pricing.proKit.allowPartPayment ?? true,
      partPaymentTotalPrice: String(pricing.proKit.partPaymentTotalPrice ?? 1800),
      partPaymentUpfront: String(pricing.proKit.partPaymentUpfront ?? 450),
      deductionWeekly: String(pricing.proKit.deductionWeekly ?? 450),
      deductionWeeks: String(pricing.proKit.deductionWeeks ?? 3),
      active: pricing.proKit.active ?? true,
    });
    setItems(pricing.items || []);
  }, [open, pricing]);

  const mut = useMutation({
    mutationFn: () =>
      updateDeliveryKitPricing({
        enabled,
        mandatoryForOnboarding: mandatory,
        items,
        standardKit: {
          id: std.id,
          name: std.name,
          totalPrice: Number(std.totalPrice) || 0,
          allowPartPayment: std.allowPartPayment,
          partPaymentTotalPrice: Number(std.partPaymentTotalPrice) || 0,
          partPaymentUpfront: Number(std.partPaymentUpfront) || 0,
          deductionWeekly: Number(std.deductionWeekly) || 0,
          deductionWeeks: Number(std.deductionWeeks) || 0,
          active: std.active,
        },
        proKit: {
          id: pro.id,
          name: pro.name,
          totalPrice: Number(pro.totalPrice) || 0,
          allowPartPayment: pro.allowPartPayment,
          partPaymentTotalPrice: Number(pro.partPaymentTotalPrice) || 0,
          partPaymentUpfront: Number(pro.partPaymentUpfront) || 0,
          deductionWeekly: Number(pro.deductionWeekly) || 0,
          deductionWeeks: Number(pro.deductionWeeks) || 0,
          active: pro.active,
        },
        reason: "Updated Delivery Kit Rates from Admin Console",
      }),
    onSuccess: () => {
      toast.success("Delivery kit rates saved & synced to Rider App!");
      void qc.invalidateQueries({ queryKey: ["admin", "delivery-kits"] });
      void qc.invalidateQueries({ queryKey: ["finance-v2"] });
      onClose();
    },
    onError: (err: any) => toast.error(err?.message || "Failed to save kit pricing."),
  });

  const recomputeWeekly = (
    pkg: typeof std,
    setter: (next: typeof std) => void,
    field: "partPaymentTotalPrice" | "partPaymentUpfront" | "deductionWeeks",
    val: string
  ) => {
    const next = { ...pkg, [field]: val };
    const bal = Math.max(0, (Number(next.partPaymentTotalPrice) || 0) - (Number(next.partPaymentUpfront) || 0));
    const wks = Math.max(1, Number(next.deductionWeeks) || 1);
    next.deductionWeekly = String(Math.round((bal / wks) * 100) / 100);
    setter(next);
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl max-h-[88vh] overflow-y-auto bg-white text-[#171717] border-[#e5e5e5]">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold flex items-center gap-1.5">
            <Settings2 className="size-4 text-[#286cf0]" />
            Edit Delivery Kit Rates &amp; EMI Policy
          </DialogTitle>
          <DialogDescription className="text-xs text-[#717680]">
            Changes apply immediately across Rider Onboarding Checkout, Razorpay order amounts &amp; Weekly EMI plans.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 text-xs">
          <div className="flex flex-wrap gap-4 rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3">
            <label className="flex items-center gap-2 cursor-pointer">
              <Checkbox checked={enabled} onCheckedChange={(c) => setEnabled(Boolean(c))} />
              <span className="font-medium">Delivery Kit Selection Enabled</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <Checkbox checked={mandatory} onCheckedChange={(c) => setMandatory(Boolean(c))} />
              <span className="font-medium">Mandatory Before Agreement Signature</span>
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[
              { title: "Standard Kit (kit_standard)", state: std, setter: setStd },
              { title: "Pro Kit (kit_pro)", state: pro, setter: setPro },
            ].map((block) => (
              <div key={block.state.id} className="rounded-lg border border-[#e5e5e5] bg-white p-3.5 space-y-2.5">
                <p className="text-xs font-semibold text-[#171717]">{block.title}</p>
                <div>
                  <Label className="text-[11px] mb-1 block">Display Name</Label>
                  <Input
                    value={block.state.name}
                    onChange={(e) => block.setter({ ...block.state, name: e.target.value })}
                    className="h-8 text-xs"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <Label className="text-[11px] mb-1 block">Full Pay Rate (₹)</Label>
                    <Input
                      type="number"
                      value={block.state.totalPrice}
                      onChange={(e) => block.setter({ ...block.state, totalPrice: e.target.value })}
                      className="h-8 text-xs tabular-nums"
                    />
                  </div>
                  <div>
                    <Label className="text-[11px] mb-1 block">EMI Total Rate (₹)</Label>
                    <Input
                      type="number"
                      value={block.state.partPaymentTotalPrice}
                      onChange={(e) => recomputeWeekly(block.state, block.setter, "partPaymentTotalPrice", e.target.value)}
                      className="h-8 text-xs tabular-nums"
                    />
                  </div>
                  <div>
                    <Label className="text-[11px] mb-1 block">Upfront Down Pay (₹)</Label>
                    <Input
                      type="number"
                      value={block.state.partPaymentUpfront}
                      onChange={(e) => recomputeWeekly(block.state, block.setter, "partPaymentUpfront", e.target.value)}
                      className="h-8 text-xs tabular-nums"
                    />
                  </div>
                  <div>
                    <Label className="text-[11px] mb-1 block">EMI Weeks</Label>
                    <Input
                      type="number"
                      value={block.state.deductionWeeks}
                      onChange={(e) => recomputeWeekly(block.state, block.setter, "deductionWeeks", e.target.value)}
                      className="h-8 text-xs tabular-nums"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2 items-end">
                  <div>
                    <Label className="text-[11px] mb-1 block">Weekly EMI (₹/wk)</Label>
                    <Input
                      type="number"
                      value={block.state.deductionWeekly}
                      onChange={(e) => block.setter({ ...block.state, deductionWeekly: e.target.value })}
                      className="h-8 text-xs tabular-nums"
                    />
                  </div>
                  <label className="flex items-center gap-1.5 pb-1.5 cursor-pointer">
                    <Checkbox
                      checked={block.state.allowPartPayment}
                      onCheckedChange={(c) => block.setter({ ...block.state, allowPartPayment: Boolean(c) })}
                    />
                    <span className="text-[11px] font-medium">Allow EMI Plan</span>
                  </label>
                </div>
              </div>
            ))}
          </div>

          <div className="rounded-lg border border-[#e5e5e5] bg-white p-3 space-y-2">
            <Label className="text-[11px] font-semibold">Included Kit Items List (Shown in Rider App)</Label>
            <div className="space-y-1.5">
              {items.map((it, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <Input
                    value={it}
                    onChange={(e) => {
                      const next = [...items];
                      next[idx] = e.target.value;
                      setItems(next);
                    }}
                    className="h-8 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => setItems(items.filter((_, i) => i !== idx))}
                    className="rounded-md p-1.5 text-[#eb4137] hover:bg-[#eb4137]/10 cursor-pointer"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              ))}
            </div>
            <div className="flex gap-2">
              <Input
                value={newItem}
                onChange={(e) => setNewItem(e.target.value)}
                placeholder="Add new kit item..."
                className="h-8 text-xs"
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  if (!newItem.trim()) return;
                  setItems([...items, newItem.trim()]);
                  setNewItem("");
                }}
              >
                <Plus className="size-3.5 mr-1" /> Add
              </Button>
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button size="sm" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            size="sm"
            disabled={mut.isPending}
            onClick={() => mut.mutate()}
            className="bg-[#286cf0] hover:bg-[#1f56c0] text-white"
          >
            {mut.isPending ? <Loader2 className="size-3.5 animate-spin mr-1" /> : null}
            Save Rates &amp; Sync Rider App
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ============================================================================
   6. MANUAL / HUB OFFLINE KIT ORDER ENTRY DIALOG
   ============================================================================ */
export function CreateManualKitOrderDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [form, setForm] = useState({
    riderPhone: "",
    riderName: "",
    city: "Kasganj",
    kitId: "kit_standard",
    paymentType: "PART_PAYMENT",
    tshirtSize: "L",
    amountPaid: "300",
    paymentMode: "cash",
    fulfillmentStatus: "DELIVERED",
    addressLine: "",
    pincode: "",
    notes: "Issued from Hub Operations",
  });

  const mut = useMutation({
    mutationFn: () =>
      createManualDeliveryKitOrder({
        ...form,
        amountPaid: parseFloat(form.amountPaid) || 0,
      }),
    onSuccess: () => {
      toast.success("Manual kit order recorded!");
      void qc.invalidateQueries({ queryKey: ["admin", "delivery-kits"] });
      onClose();
    },
    onError: (err: any) => toast.error(err?.message || "Failed to record kit order."),
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md bg-white text-[#171717] border-[#e5e5e5]">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold">Assign / Log Hub Kit Order</DialogTitle>
          <DialogDescription className="text-xs text-[#717680]">
            Record cash/UPI or EMI delivery kit issued directly from operations hub.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2.5 text-xs">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label className="text-[11px] mb-1 block">Captain Name</Label>
              <Input value={form.riderName} onChange={(e) => setForm({ ...form, riderName: e.target.value })} className="h-8 text-xs" />
            </div>
            <div>
              <Label className="text-[11px] mb-1 block">Mobile Phone (10 digits)</Label>
              <Input value={form.riderPhone} onChange={(e) => setForm({ ...form, riderPhone: e.target.value })} className="h-8 text-xs font-mono" />
            </div>
            <div>
              <Label className="text-[11px] mb-1 block">City</Label>
              <Input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} className="h-8 text-xs" />
            </div>
            <div>
              <Label className="text-[11px] mb-1 block">PIN Code</Label>
              <Input value={form.pincode} onChange={(e) => setForm({ ...form, pincode: e.target.value })} className="h-8 text-xs" />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <Label className="text-[11px] mb-1 block">Payment Plan</Label>
              <select
                value={form.paymentType}
                onChange={(e) =>
                  setForm({
                    ...form,
                    paymentType: e.target.value,
                    amountPaid: e.target.value === "FULL_PAYMENT" ? "999" : "300",
                  })
                }
                className="h-8 w-full rounded-lg border border-[#d5d7da] bg-white px-2 text-xs"
              >
                <option value="PART_PAYMENT">EMI Plan</option>
                <option value="FULL_PAYMENT">Full Payment</option>
              </select>
            </div>
            <div>
              <Label className="text-[11px] mb-1 block">Paid Now (₹)</Label>
              <Input type="number" value={form.amountPaid} onChange={(e) => setForm({ ...form, amountPaid: e.target.value })} className="h-8 text-xs" />
            </div>
            <div>
              <Label className="text-[11px] mb-1 block">Size</Label>
              <select value={form.tshirtSize} onChange={(e) => setForm({ ...form, tshirtSize: e.target.value })} className="h-8 w-full rounded-lg border border-[#d5d7da] bg-white px-2 text-xs">
                {["S", "M", "L", "XL", "XXL"].map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <Label className="text-[11px] mb-1 block">Address (Optional)</Label>
            <Input value={form.addressLine} onChange={(e) => setForm({ ...form, addressLine: e.target.value })} className="h-8 text-xs" placeholder="Leave blank for Hub Pickup" />
          </div>
        </div>
        <DialogFooter>
          <Button size="sm" variant="outline" onClick={onClose}>Cancel</Button>
          <Button size="sm" disabled={mut.isPending} onClick={() => mut.mutate()} className="bg-[#286cf0] text-white">
            {mut.isPending ? "Saving..." : "Save Kit Order"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}


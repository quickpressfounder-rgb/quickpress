import { useEffect, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import {
  Download,
  ExternalLink,
  FileText,
  IndianRupee,
  Loader2,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  Store,
  Truck,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import { Label } from "@/shared/ui/label";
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/ui/select";
import {
  assignPartner,
  assignRider,
  changeOrderStatus,
  downloadOrderInvoicePdfBlob,
  getOrderInvoicePdfUrl,
  markOrderPaymentPaid,
  notifyOrderParty,
  refundOrder,
  viewOrderInvoicePdf,
  type AdminOrder,
} from "../../api/orders";
import { toCanonicalOrderStatus } from "../../lib/orders-kpis";
import type { AdminPartner } from "../../api/partners";
import type { AdminRider } from "../../api/riders";

export function CodDeliveryPaymentFields({
  checked,
  onCheckedChange,
  paymentMethod,
  onPaymentMethodChange,
  collectedBy,
  onCollectedByChange,
  amountText,
}: {
  checked: boolean;
  onCheckedChange: (val: boolean) => void;
  paymentMethod: "cash" | "upi";
  onPaymentMethodChange: (val: "cash" | "upi") => void;
  collectedBy: "rider" | "partner" | "admin";
  onCollectedByChange: (val: "rider" | "partner" | "admin") => void;
  amountText?: string;
}) {
  return (
    <div className="rounded-xl border border-amber-300 bg-amber-50/70 p-3 space-y-2.5">
      <label className="flex items-start gap-2.5 cursor-pointer">
        <input
          type="checkbox"
          checked={checked}
          onChange={(e) => onCheckedChange(e.target.checked)}
          className="mt-0.5 size-4 rounded border-amber-400 accent-emerald-600"
        />
        <span className="text-xs font-bold text-foreground leading-snug">
          Confirm COD Payment Collected &amp; Mark Paid {amountText ? `(${amountText})` : ""}
          <span className="block text-[11px] font-normal text-muted-foreground mt-0.5">
            Sets paymentStatus = paid, syncs Finance revenue &amp; unlocks settlement.
          </span>
        </span>
      </label>

      {checked && (
        <div className="grid grid-cols-2 gap-2 pt-1">
          <div>
            <Label className="text-[11px] font-semibold">Payment Mode</Label>
            <Select value={paymentMethod} onValueChange={(v) => onPaymentMethodChange(v as "cash" | "upi")}>
              <SelectTrigger className="mt-1 h-8 text-xs bg-background">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="cash">Cash (COD)</SelectItem>
                <SelectItem value="upi">Direct UPI / Bank</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="text-[11px] font-semibold">Collected By</Label>
            <Select value={collectedBy} onValueChange={(v) => onCollectedByChange(v as "rider" | "partner" | "admin")}>
              <SelectTrigger className="mt-1 h-8 text-xs bg-background">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="rider">Delivery Captain</SelectItem>
                <SelectItem value="partner">Partner Store</SelectItem>
                <SelectItem value="admin">Admin / Direct</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
      )}
    </div>
  );
}

export function MarkOrderPaymentDialog({
  order,
  onClose,
  onSuccess,
}: {
  order: Pick<AdminOrder, "id" | "total" | "rider" | "financials"> | null;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [paymentMethod, setPaymentMethod] = useState<"cash" | "upi">("cash");
  const [collectedBy, setCollectedBy] = useState<"rider" | "partner" | "admin">("rider");
  const [transactionRef, setTransactionRef] = useState("");
  const [reason, setReason] = useState("");

  useEffect(() => {
    if (!order) return;
    setPaymentMethod("cash");
    setCollectedBy(
      order.financials?.usesOwnRiders
        ? "partner"
        : order.rider && order.rider !== "Unassigned"
        ? "rider"
        : "admin"
    );
    setTransactionRef("");
    setReason("");
  }, [order]);

  const mutation = useMutation({
    mutationFn: () => {
      if (!order) throw new Error("No order selected");
      return markOrderPaymentPaid(order.id, {
        paymentMethod,
        collectedBy,
        ...(transactionRef.trim() ? { transactionRef: transactionRef.trim() } : {}),
        ...(reason.trim() ? { reason: reason.trim() } : {}),
      });
    },
    onSuccess: () => {
      toast.success(`Payment recorded & reconciled for #${order?.id}`);
      onSuccess();
      onClose();
    },
    onError: (err: any) => toast.error(err?.message || "Failed to mark payment as paid"),
  });

  return (
    <Dialog open={Boolean(order)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md rounded-2xl border border-border bg-background">
        <DialogHeader>
          <DialogTitle className="text-base font-black flex items-center gap-2">
            <IndianRupee className="size-4 text-primary" />
            <span>Confirm COD / Payment Collection</span>
          </DialogTitle>
          <DialogDescription className="text-xs">
            Mark Order #{order?.id} ({order?.total || "₹0"}) as paid across Order, Captain/Store Custody, Finance &amp; Settlements.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-2">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="text-xs font-bold">Payment Mode</Label>
              <Select value={paymentMethod} onValueChange={(v) => setPaymentMethod(v as "cash" | "upi")}>
                <SelectTrigger className="mt-1 h-9 text-xs bg-card">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="cash">Cash Collected (COD)</SelectItem>
                  <SelectItem value="upi">Direct UPI / Bank</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs font-bold">Collected By</Label>
              <Select value={collectedBy} onValueChange={(v) => setCollectedBy(v as "rider" | "partner" | "admin")}>
                <SelectTrigger className="mt-1 h-9 text-xs bg-card">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="rider">Delivery Captain (Float)</SelectItem>
                  <SelectItem value="partner">Partner Store</SelectItem>
                  <SelectItem value="admin">Admin / Bank</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {paymentMethod === "upi" && (
            <div>
              <Label className="text-xs font-bold">UPI / UTR Reference</Label>
              <Input
                value={transactionRef}
                onChange={(e) => setTransactionRef(e.target.value)}
                placeholder="e.g. UTR 636120948122"
                className="mt-1 text-xs"
              />
            </div>
          )}

          <div>
            <Label className="text-xs font-bold">Audit Note (Optional)</Label>
            <Input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Verified with Captain / Store"
              className="mt-1 text-xs"
            />
          </div>
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button size="sm" disabled={!order || mutation.isPending} onClick={() => mutation.mutate()}>
            {mutation.isPending ? "Recording..." : "Mark Payment Paid"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ChangeOrderStatusDialog({
  order,
  onClose,
  onSuccess,
}: {
  order: AdminOrder | null;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [targetStatus, setTargetStatus] = useState("out_for_delivery");
  const [reason, setReason] = useState("");
  const [markPaid, setMarkPaid] = useState(true);
  const [payMethod, setPayMethod] = useState<"cash" | "upi">("cash");
  const [collectedBy, setCollectedBy] = useState<"rider" | "partner" | "admin">("rider");

  useEffect(() => {
    if (!order) return;
    setTargetStatus(toCanonicalOrderStatus(order.rawStatus || order.status));
    setReason("");
    const unpaid = !order.paymentReceived && !order.financials?.paymentReceived;
    setMarkPaid(unpaid && order.payment === "COD");
    setPayMethod("cash");
    setCollectedBy(
      order.financials?.usesOwnRiders
        ? "partner"
        : order.rider && order.rider !== "Unassigned"
        ? "rider"
        : "admin"
    );
  }, [order]);

  const mutation = useMutation({
    mutationFn: () => {
      if (!order) throw new Error("No order");
      const unpaid = !order.paymentReceived && !order.financials?.paymentReceived;
      return changeOrderStatus(
        order.id,
        targetStatus,
        reason.trim() || undefined,
        targetStatus === "delivered" && unpaid
          ? {
              markPaymentPaid: markPaid,
              ...(markPaid ? { paymentMethod: payMethod, collectedBy } : {}),
            }
          : undefined
      );
    },
    onSuccess: () => {
      toast.success(`Order #${order?.id} updated & synced live across all apps`);
      onSuccess();
      onClose();
    },
    onError: (err: any) => toast.error(err?.message || "Failed to update order status"),
  });

  const isUnpaid = order ? !order.paymentReceived && !order.financials?.paymentReceived : false;

  return (
    <Dialog open={Boolean(order)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md rounded-2xl border border-border bg-background">
        <DialogHeader>
          <DialogTitle className="text-base font-black flex items-center gap-2">
            <RefreshCw className="size-4 text-primary" />
            <span>Change / Recover Order Status</span>
          </DialogTitle>
          <DialogDescription className="text-xs">
            Move #{order?.id} (Current: <strong>{order?.status}</strong>) to any stage and broadcast live to Customer, Store &amp; Captain apps.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-2">
          <div>
            <Label className="text-xs font-bold">Target Lifecycle Stage</Label>
            <Select value={targetStatus} onValueChange={setTargetStatus}>
              <SelectTrigger className="mt-1 h-10 text-xs bg-card">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="pending_partner_acceptance">Pending Partner Acceptance</SelectItem>
                <SelectItem value="partner_accepted">Accepted by Partner Store</SelectItem>
                <SelectItem value="pickup_rider_assigned">Pickup Rider Assigned</SelectItem>
                <SelectItem value="picked_up">Picked Up from Customer</SelectItem>
                <SelectItem value="at_partner">Reached Store (Awaiting Handover)</SelectItem>
                <SelectItem value="store_drop_confirmed">Store Handover Confirmed</SelectItem>
                <SelectItem value="processing">In Laundry Processing / Ironing</SelectItem>
                <SelectItem value="ready_for_delivery">Ready for Delivery (Dispatch Code)</SelectItem>
                <SelectItem value="out_for_delivery">Out for Delivery (Delivery OTP)</SelectItem>
                <SelectItem value="delivery_otp_pending">Delivery OTP Pending</SelectItem>
                <SelectItem value="delivered">Delivered to Customer</SelectItem>
                <SelectItem value="cancelled">Cancelled</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div>
            <Label className="text-xs font-bold">Admin Override Reason (Optional)</Label>
            <Input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Manual dispatch recovery"
              className="mt-1 text-xs"
            />
          </div>

          {targetStatus === "delivered" && isUnpaid && (
            <CodDeliveryPaymentFields
              checked={markPaid}
              onCheckedChange={setMarkPaid}
              paymentMethod={payMethod}
              onPaymentMethodChange={setPayMethod}
              collectedBy={collectedBy}
              onCollectedByChange={setCollectedBy}
              {...(order?.total ? { amountText: order.total } : {})}
            />
          )}
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button size="sm" disabled={!order || mutation.isPending} onClick={() => mutation.mutate()}>
            {mutation.isPending ? "Updating..." : "Update Status"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function AssignPartnerDialog({
  orderId,
  city,
  partners,
  open,
  onClose,
  onSuccess,
}: {
  orderId: string;
  city: string;
  partners: AdminPartner[];
  open: boolean;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [selectedId, setSelectedId] = useState("");
  const mutation = useMutation({
    mutationFn: () => assignPartner(orderId, selectedId),
    onSuccess: () => {
      toast.success("Partner store re-assigned successfully");
      onSuccess();
      onClose();
    },
    onError: (err: any) => toast.error(err?.message || "Failed to re-assign partner"),
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md rounded-2xl border border-border bg-background">
        <DialogHeader>
          <DialogTitle className="text-base font-black flex items-center gap-2">
            <Store className="size-4 text-primary" />
            <span>Re-assign Partner Store</span>
          </DialogTitle>
          <DialogDescription className="text-xs">
            Select an active partner store in {city} for order #{orderId}.
          </DialogDescription>
        </DialogHeader>
        <div className="py-2 space-y-2">
          <Label className="text-xs font-bold">Choose Laundry Partner</Label>
          <Select value={selectedId} onValueChange={setSelectedId}>
            <SelectTrigger className="h-10 text-xs bg-card">
              <SelectValue placeholder="Select partner store" />
            </SelectTrigger>
            <SelectContent>
              {partners.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.businessName} ({p.city}) · {p.phone}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" size="sm" onClick={onClose}>Cancel</Button>
          <Button size="sm" disabled={!selectedId || mutation.isPending} onClick={() => mutation.mutate()}>
            {mutation.isPending ? "Assigning..." : "Confirm Store"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function AssignRiderDialog({
  orderId,
  city,
  riders,
  open,
  onClose,
  onSuccess,
}: {
  orderId: string;
  city: string;
  riders: AdminRider[];
  open: boolean;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [selectedId, setSelectedId] = useState("");
  const mutation = useMutation({
    mutationFn: () => assignRider(orderId, selectedId),
    onSuccess: () => {
      toast.success("Delivery Captain assigned & dispatched");
      onSuccess();
      onClose();
    },
    onError: (err: any) => toast.error(err?.message || "Failed to assign rider"),
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md rounded-2xl border border-border bg-background">
        <DialogHeader>
          <DialogTitle className="text-base font-black flex items-center gap-2">
            <Truck className="size-4 text-primary" />
            <span>Assign / Dispatch Delivery Captain</span>
          </DialogTitle>
          <DialogDescription className="text-xs">
            Smart Auto-Dispatch or manually select an active captain in {city}.
          </DialogDescription>
        </DialogHeader>
        <div className="py-2 space-y-2">
          <Label className="text-xs font-bold">Choose Active Rider</Label>
          <Select value={selectedId} onValueChange={setSelectedId}>
            <SelectTrigger className="h-10 text-xs bg-card">
              <SelectValue placeholder="Select captain or Smart Auto-Dispatch" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="rdr-auto">Smart Auto-Dispatch (Proximity Match)</SelectItem>
              {riders.map((r) => (
                <SelectItem key={r.id} value={r.id}>
                  {r.name} ({r.city} · {r.vehicle}) · {r.live}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" size="sm" onClick={onClose}>Cancel</Button>
          <Button size="sm" disabled={!selectedId || mutation.isPending} onClick={() => mutation.mutate()}>
            {mutation.isPending ? "Dispatching..." : "Dispatch Pilot"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function IssueRefundDialog({
  orderId,
  maxAmount,
  open,
  onClose,
  onSuccess,
}: {
  orderId: string;
  maxAmount: number;
  open: boolean;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [amount, setAmount] = useState(String(maxAmount || ""));
  const [attribution, setAttribution] = useState<"partner_fault" | "platform_goodwill">("partner_fault");
  const [reason, setReason] = useState("");
  const [sudoToken, setSudoToken] = useState("");

  useEffect(() => {
    if (open) {
      setAmount(maxAmount > 0 ? String(maxAmount) : "");
      setAttribution("partner_fault");
      setReason("");
      setSudoToken("");
    }
  }, [open, maxAmount]);

  const numAmt = Number(amount || 0);
  const mutation = useMutation({
    mutationFn: () =>
      refundOrder(orderId, {
        amount: numAmt,
        reason: reason.trim(),
        refundAttribution: attribution,
        ...(sudoToken.trim() ? { sudoToken: sudoToken.trim() } : {}),
      }),
    onSuccess: (res) => {
      toast.success(res.message || "Refund processed");
      onSuccess();
      onClose();
    },
    onError: (err: any) => toast.error(err?.message || "Failed to process refund"),
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md rounded-2xl border border-border bg-background">
        <DialogHeader>
          <DialogTitle className="text-base font-black flex items-center gap-2 text-destructive">
            <RotateCcw className="size-4" />
            <span>Issue Order Refund — #{orderId}</span>
          </DialogTitle>
          <DialogDescription className="text-xs">
            Generates real credit note &amp; adjusts Partner/Platform ledger. Unpaid COD orders are blocked automatically.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3 py-2">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="text-xs font-bold">Refund Amount (₹)</Label>
              <Input
                type="number"
                min="1"
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="mt-1 text-xs font-bold"
              />
            </div>
            <div>
              <Label className="text-xs font-bold">Liability Attribution</Label>
              <Select value={attribution} onValueChange={(v) => setAttribution(v as any)}>
                <SelectTrigger className="mt-1 h-9 text-xs bg-card">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="partner_fault">Partner Store Fault</SelectItem>
                  <SelectItem value="platform_goodwill">Platform Goodwill</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div>
            <Label className="text-xs font-bold">Refund Reason</Label>
            <Textarea
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Document exact reason (damage, delay, missing garment)..."
              className="mt-1 text-xs"
            />
          </div>
          {numAmt >= 5000 && (
            <div>
              <Label className="text-xs font-bold">Sudo Token (Required &gt;= ₹5,000)</Label>
              <Input
                value={sudoToken}
                onChange={(e) => setSudoToken(e.target.value)}
                placeholder="Sudo verification token"
                className="mt-1 text-xs font-mono"
              />
            </div>
          )}
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" size="sm" onClick={onClose}>Cancel</Button>
          <Button
            variant="destructive"
            size="sm"
            disabled={numAmt <= 0 || !reason.trim() || mutation.isPending}
            onClick={() => mutation.mutate()}
          >
            {mutation.isPending ? "Processing..." : `Execute Refund ₹${numAmt || 0}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function NotifyOrderPartyDialog({
  orderId,
  open,
  onClose,
  onSent,
}: {
  orderId: string;
  open: boolean;
  onClose: () => void;
  onSent: (auditTrail: any[]) => void;
}) {
  const [target, setTarget] = useState<"customer" | "partner" | "rider">("customer");
  const [channel, setChannel] = useState<"whatsapp" | "push">("whatsapp");
  const [title, setTitle] = useState(`QuickPress Order #${orderId}`);
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (open) {
      setTitle(`QuickPress Order #${orderId}`);
      setMessage("");
    }
  }, [open, orderId]);

  const mutation = useMutation({
    mutationFn: () =>
      notifyOrderParty(orderId, {
        target,
        channel,
        title: title.trim() || `Order #${orderId}`,
        message: message.trim(),
      }),
    onSuccess: (res) => {
      if (res.ok) toast.success(`${channel.toUpperCase()} sent to ${target}`);
      else toast.error(res.error || "Message logged with delivery warning");
      onSent(res.auditTrail || []);
      onClose();
    },
    onError: (err: any) => toast.error(err?.message || "Failed to dispatch notification"),
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md rounded-2xl border border-border bg-background">
        <DialogHeader>
          <DialogTitle className="text-base font-black flex items-center gap-2">
            <MessageSquare className="size-4 text-primary" />
            <span>Send Order Update — #{orderId}</span>
          </DialogTitle>
          <DialogDescription className="text-xs">
            Notify Customer, Partner Store, or Delivery Captain via WhatsApp or App Push.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3 py-2">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="text-xs font-bold">Recipient</Label>
              <Select value={target} onValueChange={(v) => setTarget(v as any)}>
                <SelectTrigger className="mt-1 h-9 text-xs bg-card"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="customer">Customer</SelectItem>
                  <SelectItem value="partner">Partner Store</SelectItem>
                  <SelectItem value="rider">Delivery Captain</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs font-bold">Channel</Label>
              <Select value={channel} onValueChange={(v) => setChannel(v as any)}>
                <SelectTrigger className="mt-1 h-9 text-xs bg-card"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="whatsapp">WhatsApp</SelectItem>
                  <SelectItem value="push">In-App Push</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {[
              { label: "Pickup Reminder", text: `QuickPress Update for #${orderId}: Please keep garments packed and ready for pickup.` },
              { label: "Delay Apology", text: `QuickPress Update for #${orderId}: Your order is in priority processing and will dispatch shortly.` },
              { label: "Dispatch Priority", text: `Priority Dispatch #${orderId}: Kindly complete pickup/handover on priority.` },
            ].map((tpl) => (
              <button
                key={tpl.label}
                type="button"
                onClick={() => setMessage(tpl.text)}
                className="rounded-lg border border-border bg-card px-2 py-1 text-[10px] font-bold hover:bg-accent cursor-pointer"
              >
                {tpl.label}
              </button>
            ))}
          </div>

          <div>
            <Label className="text-xs font-bold">Title</Label>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} className="mt-1 text-xs" />
          </div>
          <div>
            <Label className="text-xs font-bold">Message</Label>
            <Textarea
              rows={3}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Write factual status/OTP update..."
              className="mt-1 text-xs"
            />
          </div>
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" size="sm" onClick={onClose}>Cancel</Button>
          <Button size="sm" disabled={!message.trim() || mutation.isPending} onClick={() => mutation.mutate()}>
            {mutation.isPending ? "Sending..." : "Send Message"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function CancelOrderDialog({
  orderId,
  open,
  onClose,
  onSuccess,
}: {
  orderId: string;
  open: boolean;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [reason, setReason] = useState("");
  const mutation = useMutation({
    mutationFn: () => changeOrderStatus(orderId, "Cancelled", reason.trim()),
    onSuccess: () => {
      toast.success(`Order #${orderId} cancelled`);
      onSuccess();
      onClose();
    },
    onError: (err: any) => toast.error(err?.message || "Failed to cancel order"),
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md rounded-2xl border border-border bg-background">
        <DialogHeader>
          <DialogTitle className="text-base font-black text-destructive flex items-center gap-2">
            <XCircle className="size-4" />
            <span>Cancel Order #{orderId}</span>
          </DialogTitle>
          <DialogDescription className="text-xs">
            Terminates active logistics and triggers reversal in order ledger.
          </DialogDescription>
        </DialogHeader>
        <div className="py-2 space-y-2">
          <Label className="text-xs font-bold">Cancellation Reason</Label>
          <Input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Customer requested, store unavailable"
            className="text-xs"
          />
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" size="sm" onClick={onClose}>Keep Active</Button>
          <Button
            variant="destructive"
            size="sm"
            disabled={!reason.trim() || mutation.isPending}
            onClick={() => mutation.mutate()}
          >
            {mutation.isPending ? "Cancelling..." : "Confirm Cancel"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function InvoicePreviewDialog({
  orderId,
  open,
  onClose,
}: {
  orderId: string;
  open: boolean;
  onClose: () => void;
}) {
  const [downloading, setDownloading] = useState(false);
  const pdfUrl = getOrderInvoicePdfUrl(orderId);

  const handleDownload = async () => {
    setDownloading(true);
    try {
      const f = await downloadOrderInvoicePdfBlob(orderId, `QuickPress_Invoice_${orderId}.pdf`);
      toast.success(`Invoice ${f} downloaded`);
    } catch (err: any) {
      toast.error(err?.message || "Failed to download PDF");
    } finally {
      setDownloading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-4xl h-[85vh] p-0 flex flex-col overflow-hidden rounded-2xl border border-border bg-background">
        <DialogHeader className="p-4 border-b border-border bg-card flex flex-row items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex size-7 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <FileText className="size-4" />
            </div>
            <div>
              <DialogTitle className="text-sm font-black">Tax Invoice — #{orderId}</DialogTitle>
              <p className="text-[11px] text-muted-foreground">Official 3-page Tax Invoice &amp; GST Split</p>
            </div>
          </div>
          <div className="flex items-center gap-2 pr-6">
            <Button size="sm" variant="outline" className="h-8 text-xs font-bold" onClick={handleDownload} disabled={downloading}>
              <Download className="mr-1.5 size-3.5" />
              <span>Download PDF</span>
            </Button>
            <Button size="sm" variant="outline" className="h-8 text-xs font-bold" onClick={() => viewOrderInvoicePdf(orderId)}>
              <ExternalLink className="mr-1.5 size-3.5" />
              <span>Open in Tab</span>
            </Button>
          </div>
        </DialogHeader>
        <div className="flex-1 w-full bg-muted relative">
          {pdfUrl ? (
            <iframe src={pdfUrl} title={`Tax Invoice ${orderId}`} className="w-full h-full border-0" />
          ) : (
            <div className="flex items-center justify-center h-full">
              <Loader2 className="size-8 animate-spin text-muted-foreground" />
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}


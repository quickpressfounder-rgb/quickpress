import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Ban,
  Bell,
  ExternalLink,
  Mail,
  MessageSquare,
  RotateCcw,
  Send,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/dialog";
import {
  issueCustomerRefund,
  postCustomerNotice,
  sendCustomerEmail,
  sendCustomerNotification,
  sendCustomerWhatsapp,
  setCustomerBlocked,
  suspendCustomer,
  updateCustomerKyc,
  type Customer360Data,
} from "../../api/customers";
import { toCustomerWaUrl } from "../../lib/customers-kpis";
import { useStaffPermissions } from "../../lib/rbac";

export function CustomerRefundDialog({
  open,
  customerId,
  customerName,
  orders,
  defaultOrderId = "",
  onClose,
}: {
  open: boolean;
  customerId: string;
  customerName: string;
  orders: Customer360Data["orders"];
  defaultOrderId?: string;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const { canPay } = useStaffPermissions();
  const allowRefundPayment = canPay("customers");
  const [orderId, setOrderId] = useState(defaultOrderId);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("wallet");
  const [reason, setReason] = useState("Quality / Turnaround Compensation");
  const [notes, setNotes] = useState("");
  const [sendPush, setSendPush] = useState(true);

  useEffect(() => {
    if (open) {
      const chosen = defaultOrderId || orders[0]?.id || "";
      setOrderId(chosen);
      const match = orders.find((o) => o.id === chosen);
      if (match && typeof match.amount === "number" && match.amount > 0) {
        setAmount(String(match.amount));
      } else {
        setAmount("");
      }
      setNotes("");
    }
  }, [open, defaultOrderId, orders]);

  const mut = useMutation({
    mutationFn: () =>
      issueCustomerRefund(customerId, {
        orderId: orderId.trim(),
        amount: Number(amount),
        method,
        reason: reason.trim() || "Admin Issued Refund",
        ...(notes.trim() ? { notes: notes.trim() } : {}),
        sendPush,
      }),
    onSuccess: () => {
      toast.success(
        method === "wallet"
          ? `₹${amount} refunded directly to ${customerName}'s QuickPress Wallet`
          : `₹${amount} refund record initiated via ${method}`
      );
      void qc.invalidateQueries({ queryKey: ["admin", "customer-360", customerId] });
      void qc.invalidateQueries({ queryKey: ["admin", "customers"] });
      onClose();
    },
    onError: (err: any) => toast.error(err?.message || "Failed to issue refund"),
  });

  const handleSelectOrder = (nextId: string) => {
    setOrderId(nextId);
    const match = orders.find((o) => o.id === nextId);
    if (match && typeof match.amount === "number" && match.amount > 0 && !amount) {
      setAmount(String(match.amount));
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => (!v ? onClose() : undefined)}>
      <DialogContent className="max-w-lg rounded-xl border border-[#e5e5e5] bg-white p-6">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base font-semibold text-[#171717]">
            <RotateCcw className="size-4 text-[#eb4137]" />
            Issue Refund — {customerName}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-3 pt-2 text-xs">
          <div>
            <label className="block font-medium text-[#717680] mb-1">
              Select Order
            </label>
            <select
              value={orderId}
              onChange={(e) => handleSelectOrder(e.target.value)}
              className="h-9 w-full rounded-lg border border-[#d5d7da] bg-white px-3 text-xs text-[#171717] focus:border-[#286cf0] focus:outline-none"
            >
              <option value="">General Customer Refund (No Order Link)</option>
              {orders.map((o) => (
                <option key={o.id} value={o.id}>
                  {(o.code || o.id)} — ₹{o.amount ?? 0} ({o.service || "Order"} · {o.status})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-[#717680] mb-1">
                Refund Amount (₹) *
              </label>
              <input
                type="number"
                min="1"
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="e.g. 150"
                className="h-9 w-full rounded-lg border border-[#d5d7da] px-3 text-xs text-[#171717] focus:border-[#286cf0] focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-medium text-[#717680] mb-1">
                Refund Method
              </label>
              <select
                value={method}
                onChange={(e) => setMethod(e.target.value)}
                className="h-9 w-full rounded-lg border border-[#d5d7da] bg-white px-3 text-xs text-[#171717] focus:border-[#286cf0] focus:outline-none"
              >
                <option value="wallet">QuickPress Wallet (Instant Credit)</option>
                <option value="upi">UPI / IMPS Transfer</option>
                <option value="original">Original Payment Source (Gateway)</option>
                <option value="cash">Cash Adjustment</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block font-medium text-[#717680] mb-1">
              Refund Reason *
            </label>
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Garment damage / SLA delay / Overcharge"
              className="h-9 w-full rounded-lg border border-[#d5d7da] px-3 text-xs text-[#171717] focus:border-[#286cf0] focus:outline-none"
            />
          </div>

          <div>
            <label className="block font-medium text-[#717680] mb-1">
              Internal / Reference Notes (Optional)
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="UTR reference, complaint ticket ID, or verification notes..."
              className="w-full rounded-lg border border-[#d5d7da] p-2.5 text-xs text-[#171717] focus:border-[#286cf0] focus:outline-none"
            />
          </div>

          <label className="flex items-center gap-2 pt-1 text-xs font-medium text-[#171717] cursor-pointer">
            <input
              type="checkbox"
              checked={sendPush}
              onChange={(e) => setSendPush(e.target.checked)}
              className="rounded border-[#d5d7da]"
            />
            Send real Push Notification & in-app alert to customer
          </label>
        </div>

        <div className="flex justify-end gap-2 pt-4">
          <button
            type="button"
            onClick={onClose}
            className="h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!allowRefundPayment || !(Number(amount) > 0) || !reason.trim() || mut.isPending}
            title={!allowRefundPayment ? "Requires customers:payment permission" : undefined}
            onClick={() => mut.mutate()}
            className="inline-flex items-center gap-1.5 h-8 rounded-lg bg-[#eb4137] px-3.5 text-xs font-medium text-white hover:bg-[#d33329] disabled:opacity-50 cursor-pointer"
          >
            <RotateCcw className="size-3.5" />
            <span>
              {!allowRefundPayment
                ? "Payment Permission Required"
                : mut.isPending
                ? "Processing..."
                : "Confirm Refund"}
            </span>
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export type CommsChannelMode = "push" | "whatsapp" | "email";

export function CustomerCommsDialog({
  open,
  initialChannel,
  customerId,
  customerName,
  phone,
  email,
  onClose,
}: {
  open: boolean;
  initialChannel: CommsChannelMode;
  customerId: string;
  customerName: string;
  phone: string;
  email: string;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [channel, setChannel] = useState<CommsChannelMode>(initialChannel);
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (open) {
      setChannel(initialChannel);
      setTitle(
        initialChannel === "email"
          ? `Important Update from QuickPress for ${customerName}`
          : initialChannel === "push"
          ? "QuickPress Update"
          : "QuickPress Support Message"
      );
      setMessage(
        initialChannel === "whatsapp"
          ? `Namaste ${customerName}, QuickPress Customer Support Team se sampark kar rahe hain.`
          : ""
      );
    }
  }, [open, initialChannel, customerName]);

  const sendMut = useMutation({
    mutationFn: async () => {
      if (channel === "push") {
        return await sendCustomerNotification(customerId, title.trim() || "QuickPress", message.trim());
      }
      if (channel === "whatsapp") {
        return await sendCustomerWhatsapp(customerId, {
          message: message.trim(),
          title: title.trim() || "Admin WhatsApp",
          phone: phone !== "—" ? phone : "",
        });
      }
      return await sendCustomerEmail(customerId, {
        subject: title.trim() || "Message from QuickPress",
        message: message.trim(),
        email: email !== "—" ? email : "",
      });
    },
    onSuccess: (res: any) => {
      if (channel === "push") {
        const fcmCount = Number(res?.fcmDeliveredCount ?? 0);
        toast.success(
          fcmCount > 0
            ? `Push delivered to ${fcmCount} device(s) & saved in customer app inbox`
            : "Saved to customer in-app notifications (0 registered FCM tokens)"
        );
      } else if (channel === "whatsapp") {
        toast.success(`WhatsApp message dispatched to ${res?.phone || phone}`);
      } else {
        toast.success(`Email sent to ${res?.email || email}`);
      }
      void qc.invalidateQueries({ queryKey: ["admin", "customer-360", customerId] });
      onClose();
    },
    onError: (err: any) => toast.error(err?.message || "Dispatch failed"),
  });

  const waUrl = channel === "whatsapp" ? toCustomerWaUrl(phone, message) : null;

  return (
    <Dialog open={open} onOpenChange={(v) => (!v ? onClose() : undefined)}>
      <DialogContent className="max-w-lg rounded-xl border border-[#e5e5e5] bg-white p-6">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base font-semibold text-[#171717]">
            {channel === "push" ? (
              <Bell className="size-4 text-[#286cf0]" />
            ) : channel === "whatsapp" ? (
              <MessageSquare className="size-4 text-[#248b53]" />
            ) : (
              <Mail className="size-4 text-[#286cf0]" />
            )}
            <span>Outreach — {customerName}</span>
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-3 pt-2 text-xs">
          {/* Channel Switcher */}
          <div className="grid grid-cols-3 gap-1.5 rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-1">
            {(
              [
                { id: "push", label: "Push Notification" },
                { id: "whatsapp", label: "WhatsApp" },
                { id: "email", label: "Email" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setChannel(opt.id)}
                className={`rounded-md py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  channel === opt.id
                    ? "bg-[#171717] text-white"
                    : "text-[#717680] hover:text-[#171717]"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] px-3 py-2 text-[#717680]">
            Target:{" "}
            <span className="font-semibold text-[#171717]">
              {channel === "whatsapp"
                ? phone || "No phone on file"
                : channel === "email"
                ? email || "No email on file"
                : `App Push + Notifications Inbox (${customerId})`}
            </span>
          </div>

          <div>
            <label className="block font-medium text-[#717680] mb-1">
              {channel === "email"
                ? "Email Subject *"
                : channel === "push"
                ? "Notification Title *"
                : "Reference Subject"}
            </label>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={channel === "email" ? "Subject line" : "Title"}
              className="h-9 w-full rounded-lg border border-[#d5d7da] px-3 text-xs text-[#171717] focus:border-[#286cf0] focus:outline-none"
            />
          </div>

          <div>
            <label className="block font-medium text-[#717680] mb-1">
              Message Body *
            </label>
            <textarea
              rows={4}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Write your message..."
              className="w-full rounded-lg border border-[#d5d7da] p-2.5 text-xs text-[#171717] focus:border-[#286cf0] focus:outline-none"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-4">
          {waUrl ? (
            <a
              href={waUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-xs font-medium text-[#248b53] hover:underline"
            >
              <span>Open in WhatsApp Web</span>
              <ExternalLink className="size-3" />
            </a>
          ) : (
            <span />
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!message.trim() || sendMut.isPending}
              onClick={() => sendMut.mutate()}
              className="inline-flex items-center gap-1.5 h-8 rounded-lg bg-[#286cf0] px-3.5 text-xs font-medium text-white hover:bg-[#1e5bd8] disabled:opacity-50 cursor-pointer"
            >
              <Send className="size-3.5" />
              <span>
                {sendMut.isPending
                  ? "Sending..."
                  : channel === "push"
                  ? "Send Push"
                  : channel === "whatsapp"
                  ? "Send WhatsApp"
                  : "Send Email"}
              </span>
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function CustomerNoticeDialog({
  open,
  customerId,
  customerName,
  onClose,
}: {
  open: boolean;
  customerId: string;
  customerName: string;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [severity, setSeverity] = useState("info");
  const [sendPush, setSendPush] = useState(true);

  useEffect(() => {
    if (open) {
      setTitle("");
      setMessage("");
      setSeverity("info");
      setSendPush(true);
    }
  }, [open]);

  const mut = useMutation({
    mutationFn: () =>
      postCustomerNotice(customerId, {
        title: title.trim(),
        message: message.trim(),
        severity,
        sendPush,
      }),
    onSuccess: () => {
      toast.success(`Formal notice posted for ${customerName}`);
      void qc.invalidateQueries({ queryKey: ["admin", "customer-360", customerId] });
      onClose();
    },
    onError: (err: any) => toast.error(err?.message || "Failed to post notice"),
  });

  return (
    <Dialog open={open} onOpenChange={(v) => (!v ? onClose() : undefined)}>
      <DialogContent className="max-w-lg rounded-xl border border-[#e5e5e5] bg-white p-6">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base font-semibold text-[#171717]">
            <ShieldAlert className="size-4 text-[#f59e0b]" />
            Post Account Notice — {customerName}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-3 pt-2 text-xs">
          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <label className="block font-medium text-[#717680] mb-1">
                Notice Title *
              </label>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. COD Abuse Warning / KYC Hold Notice"
                className="h-9 w-full rounded-lg border border-[#d5d7da] px-3 text-xs text-[#171717] focus:border-[#286cf0] focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-medium text-[#717680] mb-1">
                Severity
              </label>
              <select
                value={severity}
                onChange={(e) => setSeverity(e.target.value)}
                className="h-9 w-full rounded-lg border border-[#d5d7da] bg-white px-3 text-xs text-[#171717] focus:border-[#286cf0] focus:outline-none"
              >
                <option value="info">Info</option>
                <option value="warning">Warning</option>
                <option value="critical">Critical</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block font-medium text-[#717680] mb-1">
              Notice Details *
            </label>
            <textarea
              rows={4}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Explain policy note, restriction context, or SLA instruction..."
              className="w-full rounded-lg border border-[#d5d7da] p-2.5 text-xs text-[#171717] focus:border-[#286cf0] focus:outline-none"
            />
          </div>

          <label className="flex items-center gap-2 pt-1 text-xs font-medium text-[#171717] cursor-pointer">
            <input
              type="checkbox"
              checked={sendPush}
              onChange={(e) => setSendPush(e.target.checked)}
              className="rounded border-[#d5d7da]"
            />
            Also send live Push Notification to customer device
          </label>
        </div>

        <div className="flex justify-end gap-2 pt-4">
          <button
            type="button"
            onClick={onClose}
            className="h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!title.trim() || !message.trim() || mut.isPending}
            onClick={() => mut.mutate()}
            className="inline-flex items-center gap-1.5 h-8 rounded-lg bg-[#171717] px-3.5 text-xs font-medium text-white hover:bg-[#333] disabled:opacity-50 cursor-pointer"
          >
            <Send className="size-3.5" />
            <span>{mut.isPending ? "Posting..." : "Post Notice"}</span>
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function CustomerStatusDialog({
  open,
  mode,
  customerId,
  customerName,
  onClose,
}: {
  open: boolean;
  mode: "suspend" | "block";
  customerId: string;
  customerName: string;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [reason, setReason] = useState("");

  useEffect(() => {
    if (open) setReason("");
  }, [open, mode]);

  const mut = useMutation({
    mutationFn: async () => {
      if (mode === "suspend") {
        return await suspendCustomer(customerId, reason.trim() || "Admin suspension");
      }
      return await setCustomerBlocked(customerId, true, reason.trim() || "Blocked by Admin");
    },
    onSuccess: () => {
      toast.success(
        mode === "suspend"
          ? `${customerName} suspended`
          : `${customerName} permanently blocked & sessions logged out`
      );
      void qc.invalidateQueries({ queryKey: ["admin", "customer-360", customerId] });
      void qc.invalidateQueries({ queryKey: ["admin", "customers"] });
      onClose();
    },
    onError: (err: any) => toast.error(err?.message || "Failed to update account status"),
  });

  return (
    <Dialog open={open} onOpenChange={(v) => (!v ? onClose() : undefined)}>
      <DialogContent className="max-w-md rounded-xl border border-[#e5e5e5] bg-white p-6">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base font-semibold text-[#171717]">
            <Ban className={`size-4 ${mode === "block" ? "text-[#eb4137]" : "text-[#f59e0b]"}`} />
            {mode === "block" ? `Block Account — ${customerName}` : `Suspend Account — ${customerName}`}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-3 pt-2 text-xs">
          <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3 text-[#717680]">
            {mode === "block"
              ? "Blocking prevents new sign-ins, revokes active device sessions, and prevents checkout across Customer apps."
              : "Suspending places the account under temporary administrative hold without purging historical records."}
          </div>

          <div>
            <label className="block font-medium text-[#717680] mb-1">
              Action Reason *
            </label>
            <textarea
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Repeated COD refusals / Fraudulent dispute"
              className="w-full rounded-lg border border-[#d5d7da] p-2.5 text-xs text-[#171717] focus:border-[#286cf0] focus:outline-none"
            />
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-4">
          <button
            type="button"
            onClick={onClose}
            className="h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!reason.trim() || mut.isPending}
            onClick={() => mut.mutate()}
            className={`inline-flex items-center gap-1.5 h-8 rounded-lg px-3.5 text-xs font-medium text-white disabled:opacity-50 cursor-pointer ${
              mode === "block" ? "bg-[#eb4137] hover:bg-[#d33329]" : "bg-[#f59e0b] hover:bg-[#d97706]"
            }`}
          >
            <Ban className="size-3.5" />
            <span>
              {mut.isPending ? "Saving..." : mode === "block" ? "Confirm Block" : "Confirm Suspend"}
            </span>
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function CustomerKycDialog({
  open,
  customerId,
  customerName,
  initialKyc,
  onClose,
}: {
  open: boolean;
  customerId: string;
  customerName: string;
  initialKyc: Customer360Data["kyc"];
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [kycStatus, setKycStatus] = useState(initialKyc?.kycStatus || "Pending Verification");
  const [idType, setIdType] = useState(initialKyc?.idType || "Aadhaar / Phone OTP");
  const [idNumber, setIdNumber] = useState(initialKyc?.idNumber || "");
  const [gstin, setGstin] = useState(initialKyc?.gstin || "");
  const [kycNotes, setKycNotes] = useState(initialKyc?.kycNotes || "");
  const [phoneVerified, setPhoneVerified] = useState(Boolean(initialKyc?.phoneVerified));
  const [emailVerified, setEmailVerified] = useState(Boolean(initialKyc?.emailVerified));

  useEffect(() => {
    if (open) {
      setKycStatus(initialKyc?.kycStatus || "Pending Verification");
      setIdType(initialKyc?.idType || "Aadhaar / Phone OTP");
      setIdNumber(initialKyc?.idNumber || "");
      setGstin(initialKyc?.gstin || "");
      setKycNotes(initialKyc?.kycNotes || "");
      setPhoneVerified(Boolean(initialKyc?.phoneVerified));
      setEmailVerified(Boolean(initialKyc?.emailVerified));
    }
  }, [open, initialKyc]);

  const mut = useMutation({
    mutationFn: () =>
      updateCustomerKyc(customerId, {
        kycStatus,
        idType,
        idNumber: idNumber.trim(),
        gstin: gstin.trim(),
        kycNotes: kycNotes.trim(),
        phoneVerified,
        emailVerified,
      }),
    onSuccess: () => {
      toast.success(`KYC updated for ${customerName}`);
      void qc.invalidateQueries({ queryKey: ["admin", "customer-360", customerId] });
      void qc.invalidateQueries({ queryKey: ["admin", "customers"] });
      onClose();
    },
    onError: (err: any) => toast.error(err?.message || "Failed to update KYC"),
  });

  return (
    <Dialog open={open} onOpenChange={(v) => (!v ? onClose() : undefined)}>
      <DialogContent className="max-w-lg rounded-xl border border-[#e5e5e5] bg-white p-6">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base font-semibold text-[#171717]">
            <ShieldCheck className="size-4 text-[#286cf0]" />
            KYC & Identity Verification — {customerName}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-3 pt-2 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-[#717680] mb-1">
                KYC Status
              </label>
              <select
                value={kycStatus}
                onChange={(e) => setKycStatus(e.target.value)}
                className="h-9 w-full rounded-lg border border-[#d5d7da] bg-white px-3 text-xs text-[#171717] focus:border-[#286cf0] focus:outline-none"
              >
                <option value="Verified">Verified</option>
                <option value="Pending Verification">Pending Verification</option>
                <option value="Phone Verified Only">Phone Verified Only</option>
                <option value="Rejected">Rejected</option>
              </select>
            </div>

            <div>
              <label className="block font-medium text-[#717680] mb-1">
                ID Document Type
              </label>
              <input
                value={idType}
                onChange={(e) => setIdType(e.target.value)}
                placeholder="Aadhaar / PAN / DL"
                className="h-9 w-full rounded-lg border border-[#d5d7da] px-3 text-xs text-[#171717] focus:border-[#286cf0] focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-[#717680] mb-1">
                Document Number (Masked / Full)
              </label>
              <input
                value={idNumber}
                onChange={(e) => setIdNumber(e.target.value)}
                placeholder="e.g. XXXX-XXXX-4521"
                className="h-9 w-full rounded-lg border border-[#d5d7da] px-3 text-xs text-[#171717] focus:border-[#286cf0] focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-medium text-[#717680] mb-1">
                B2B / Billing GSTIN (Optional)
              </label>
              <input
                value={gstin}
                onChange={(e) => setGstin(e.target.value)}
                placeholder="Optional 15-char GSTIN"
                className="h-9 w-full rounded-lg border border-[#d5d7da] px-3 text-xs text-[#171717] focus:border-[#286cf0] focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-5 pt-1">
            <label className="flex items-center gap-2 font-medium text-[#171717] cursor-pointer">
              <input
                type="checkbox"
                checked={phoneVerified}
                onChange={(e) => setPhoneVerified(e.target.checked)}
                className="rounded border-[#d5d7da]"
              />
              Phone Verified
            </label>
            <label className="flex items-center gap-2 font-medium text-[#171717] cursor-pointer">
              <input
                type="checkbox"
                checked={emailVerified}
                onChange={(e) => setEmailVerified(e.target.checked)}
                className="rounded border-[#d5d7da]"
              />
              Email Verified
            </label>
          </div>

          <div>
            <label className="block font-medium text-[#717680] mb-1">
              Verification Remarks
            </label>
            <textarea
              rows={2}
              value={kycNotes}
              onChange={(e) => setKycNotes(e.target.value)}
              placeholder="Admin audit remarks..."
              className="w-full rounded-lg border border-[#d5d7da] p-2.5 text-xs text-[#171717] focus:border-[#286cf0] focus:outline-none"
            />
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-4">
          <button
            type="button"
            onClick={onClose}
            className="h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={mut.isPending}
            onClick={() => mut.mutate()}
            className="inline-flex items-center gap-1.5 h-8 rounded-lg bg-[#286cf0] px-3.5 text-xs font-medium text-white hover:bg-[#1e5bd8] disabled:opacity-50 cursor-pointer"
          >
            <ShieldCheck className="size-3.5" />
            <span>{mut.isPending ? "Saving..." : "Save KYC"}</span>
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}


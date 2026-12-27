import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bike,
  CheckCircle2,
  Download,
  FileText,
  IndianRupee,
  Lock,
  MinusCircle,
  Plus,
  PlusCircle,
  Search,
  ShieldCheck,
  Store,
  Unlock,
  User,
} from "lucide-react";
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
import { Textarea } from "@/shared/ui/textarea";
import {
  adjustWalletBalance,
  fetchAccountWalletHistory,
  initiateAdminRefund,
  toggleWalletBlock,
  type AccountWallet,
} from "../../api/wallet";
import { exportCsvData } from "../../lib/crm-pdf-export";

export function IssueRefundDialog({ disabled = false }: { disabled?: boolean }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [orderNumber, setOrderNumber] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<"wallet" | "gateway">("wallet");
  const [reason, setReason] = useState("Pickup Slot Delay Cancellation");
  const [notes, setNotes] = useState("");

  const mutation = useMutation({
    mutationFn: () =>
      initiateAdminRefund({
        orderId: orderNumber.trim().startsWith("ord-") ? orderNumber.trim() : `ord-${orderNumber.trim()}`,
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        amount: parseFloat(amount) || 0,
        method,
        reason,
        notes,
      }),
    onSuccess: (data) => {
      toast.success(`Refund ₹${data.amount} processed via ${data.methodLabel}.`);
      setOpen(false);
      setOrderNumber("");
      setCustomerName("");
      setCustomerPhone("");
      setAmount("");
      setNotes("");
      queryClient.invalidateQueries({ queryKey: ["admin", "finance", "refunds"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "finance", "refund-stats"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "finance", "all-wallets"] });
    },
    onError: (err: any) => toast.error(err?.message || "Failed to process refund."),
  });

  const canSubmit =
    Boolean(orderNumber.trim()) &&
    Boolean(customerName.trim()) &&
    Boolean(customerPhone.trim()) &&
    Number(amount) > 0 &&
    !mutation.isPending;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#05ac5f] px-3 text-xs font-medium text-white hover:bg-[#048a4c] disabled:opacity-40 cursor-pointer"
        >
          <Plus className="size-3.5" />
          <span>Issue Refund</span>
        </button>
      </DialogTrigger>

      <DialogContent className="max-w-md bg-white border-[#e5e5e5]">
        <DialogHeader>
          <DialogTitle className="text-base font-semibold text-[#171717]">Issue Customer Refund</DialogTitle>
          <DialogDescription className="text-xs text-[#717680]">
            Credit customer wallet instantly or trigger gateway reversal.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-2 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-[11px] font-semibold text-[#171717]">Order Code *</Label>
              <Input placeholder="QP1041" value={orderNumber} onChange={(e) => setOrderNumber(e.target.value)} className="h-8 text-xs font-mono" />
            </div>
            <div className="space-y-1">
              <Label className="text-[11px] font-semibold text-[#171717]">Amount (₹) *</Label>
              <Input type="number" placeholder="150" value={amount} onChange={(e) => setAmount(e.target.value)} className="h-8 text-xs font-mono text-[#eb4137]" />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-[11px] font-semibold text-[#171717]">Customer Name *</Label>
              <Input placeholder="Full Name" value={customerName} onChange={(e) => setCustomerName(e.target.value)} className="h-8 text-xs" />
            </div>
            <div className="space-y-1">
              <Label className="text-[11px] font-semibold text-[#171717]">Phone *</Label>
              <Input placeholder="+91 98765 43210" value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} className="h-8 text-xs font-mono" />
            </div>
          </div>

          <div className="space-y-1">
            <Label className="text-[11px] font-semibold text-[#171717]">Refund Channel</Label>
            <Select value={method} onValueChange={(v: any) => setMethod(v)}>
              <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="wallet">QuickPress Wallet (Instant)</SelectItem>
                <SelectItem value="gateway">Original Payment Gateway (3-5 Days)</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <Label className="text-[11px] font-semibold text-[#171717]">Reason</Label>
            <Select value={reason} onValueChange={setReason}>
              <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="Pickup Slot Delay Cancellation">Pickup Slot Delay Cancellation</SelectItem>
                <SelectItem value="Promotional Voucher Adjustment">Promotional Voucher Adjustment</SelectItem>
                <SelectItem value="Garment Stain Rework Claim">Garment Stain Rework / Quality Grievance</SelectItem>
                <SelectItem value="Customer Initiated Order Cancel">Customer Initiated Order Cancel</SelectItem>
                <SelectItem value="Store Hub Capacity Rejection">Store Hub Capacity Rejection</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <Label className="text-[11px] font-semibold text-[#171717]">Audit Notes</Label>
            <Textarea rows={2} placeholder="Audit explanation..." value={notes} onChange={(e) => setNotes(e.target.value)} className="text-xs resize-none" />
          </div>
        </div>

        <DialogFooter>
          <button type="button" onClick={() => setOpen(false)} className="inline-flex h-8 items-center rounded-md border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer">
            Cancel
          </button>
          <button
            type="button"
            onClick={() => mutation.mutate()}
            disabled={!canSubmit}
            className="inline-flex h-8 items-center rounded-md bg-[#05ac5f] px-3 text-xs font-medium text-white hover:bg-[#048a4c] disabled:opacity-50 cursor-pointer"
          >
            {mutation.isPending ? "Processing..." : `Execute ₹${amount || 0} Refund`}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function AdjustBalanceDialog({ target, onClose }: { target: AccountWallet; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [amount, setAmount] = useState("100");
  const [type, setType] = useState<"credit" | "debit">("credit");
  const [presetCategory, setPresetCategory] = useState("Goodwill / Courtesy Credit");
  const [remarks, setRemarks] = useState("");

  const numAmount = parseFloat(amount) || 0;
  const newBalance = type === "credit" ? target.balance + numAmount : target.balance - numAmount;

  const mutation = useMutation({
    mutationFn: () =>
      adjustWalletBalance({
        accountId: target.id,
        role: target.role,
        amount: numAmount,
        type,
        reason: remarks.trim() ? `${presetCategory} - ${remarks.trim()}` : presetCategory,
      }),
    onSuccess: (data) => {
      toast.success(
        `Wallet ${type === "credit" ? "recharged" : "debited"}. New Balance: ₹${data.newBalance.toFixed(2)}`
      );
      onClose();
      queryClient.invalidateQueries({ queryKey: ["admin", "finance", "all-wallets"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "finance", "transactions"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "finance", "kpis"] });
    },
    onError: (err: any) => toast.error(err?.message || "Failed to adjust balance."),
  });

  const amountPresets = [50, 100, 250, 500, 1000, 2000, 5000];

  return (
    <Dialog open={Boolean(target)} onOpenChange={() => onClose()}>
      <DialogContent className="max-w-md bg-white border-[#e5e5e5]">
        <DialogHeader>
          <DialogTitle className="text-base font-semibold text-[#171717] flex items-center gap-2">
            <IndianRupee className="size-4 text-[#05ac5f]" />
            Wallet Balance Adjustment
          </DialogTitle>
          <DialogDescription className="text-xs text-[#717680]">
            {target.name} ({target.role.toUpperCase()})
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-2 text-xs">
          <div className="rounded-lg bg-[#fafafa] p-3 border border-[#e5e5e5] flex items-center justify-between">
            <div>
              <p className="font-semibold text-[#171717]">{target.name}</p>
              <p className="text-[11px] text-[#717680] font-mono">{target.phone} · {target.city || "Default Hub"}</p>
            </div>
            <div className="text-right">
              <span className="text-[10px] font-semibold text-[#717680] uppercase">Current</span>
              <p className="font-semibold text-sm text-[#171717] tabular-nums">₹{target.balance.toFixed(2)}</p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                setType("credit");
                setPresetCategory("Goodwill / Courtesy Credit");
              }}
              className={`flex items-center justify-center gap-1.5 h-8 rounded-md text-xs font-semibold cursor-pointer ${
                type === "credit" ? "bg-[#05ac5f] text-white" : "bg-[#fafafa] border border-[#e5e5e5] text-[#171717]"
              }`}
            >
              <PlusCircle className="size-3.5" />
              <span>Recharge (+)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setType("debit");
                setPresetCategory("Administrative Penalty / Surcharge");
              }}
              className={`flex items-center justify-center gap-1.5 h-8 rounded-md text-xs font-semibold cursor-pointer ${
                type === "debit" ? "bg-[#eb4137] text-white" : "bg-[#fafafa] border border-[#e5e5e5] text-[#171717]"
              }`}
            >
              <MinusCircle className="size-3.5" />
              <span>Deduct (-)</span>
            </button>
          </div>

          <div className="space-y-1">
            <Label className="text-[11px] font-semibold text-[#171717]">Amount (₹)</Label>
            <Input type="number" min="1" step="1" value={amount} onChange={(e) => setAmount(e.target.value)} className="h-8 text-xs font-mono font-semibold" />
            <div className="flex flex-wrap gap-1.5 pt-1">
              {amountPresets.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setAmount(preset.toString())}
                  className={`h-6 px-2 text-[11px] font-medium rounded border cursor-pointer ${
                    amount === preset.toString() ? "bg-[#286cf0] text-white border-[#286cf0]" : "bg-white text-[#171717] border-[#e5e5e5]"
                  }`}
                >
                  ₹{preset}
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-lg p-3 border border-[#e5e5e5] bg-[#fafafa] text-xs space-y-1">
            <div className="flex justify-between text-[#717680]">
              <span>Calculation</span>
              <span className="font-mono tabular-nums">
                ₹{target.balance.toFixed(2)} {type === "credit" ? "+" : "-"} ₹{numAmount.toFixed(2)}
              </span>
            </div>
            <div className="flex justify-between font-semibold text-[#171717] pt-1 border-t border-[#e5e5e5]">
              <span>Projected Balance</span>
              <span className={`font-mono tabular-nums ${newBalance < 0 ? "text-[#eb4137]" : "text-[#05ac5f]"}`}>
                ₹{newBalance.toFixed(2)}
              </span>
            </div>
          </div>

          <div className="space-y-1">
            <Label className="text-[11px] font-semibold text-[#171717]">Category</Label>
            <Select value={presetCategory} onValueChange={setPresetCategory}>
              <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                {type === "credit" ? (
                  <>
                    <SelectItem value="Goodwill / Courtesy Credit">Goodwill / Courtesy Credit</SelectItem>
                    <SelectItem value="Promotional Loyalty Bonus">Promotional Loyalty Bonus</SelectItem>
                    <SelectItem value="Offline Cash Direct Deposit">Offline Cash Direct Deposit</SelectItem>
                    <SelectItem value="Dispute Resolution Compensation">Dispute Resolution Compensation</SelectItem>
                    <SelectItem value="System Balance Correction">System Balance Correction</SelectItem>
                  </>
                ) : (
                  <>
                    <SelectItem value="Administrative Penalty / Surcharge">Administrative Penalty / Surcharge</SelectItem>
                    <SelectItem value="Dispute Rework / Damage Deduction">Dispute Rework / Damage Deduction</SelectItem>
                    <SelectItem value="Duplicate Credit Reversal">Duplicate Credit Reversal</SelectItem>
                    <SelectItem value="Order Cancellation Charge">Order Cancellation Charge</SelectItem>
                    <SelectItem value="Manual Float Recovery">Manual Float Recovery</SelectItem>
                  </>
                )}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <Label className="text-[11px] font-semibold text-[#171717]">Audit Remarks</Label>
            <Input value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Ticket / reference note" className="h-8 text-xs" />
          </div>
        </div>

        <DialogFooter>
          <button type="button" onClick={onClose} className="inline-flex h-8 items-center rounded-md border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer">
            Cancel
          </button>
          <button
            type="button"
            onClick={() => mutation.mutate()}
            disabled={numAmount <= 0 || mutation.isPending}
            className={`inline-flex h-8 items-center rounded-md px-3 text-xs font-medium text-white disabled:opacity-50 cursor-pointer ${
              type === "credit" ? "bg-[#05ac5f] hover:bg-[#048a4c]" : "bg-[#eb4137] hover:bg-[#d92d20]"
            }`}
          >
            {mutation.isPending ? "Executing..." : `Confirm ₹${numAmount.toFixed(2)} ${type === "credit" ? "Credit" : "Debit"}`}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function UserWalletStatementDialog({ target, onClose }: { target: AccountWallet; onClose: () => void }) {
  const historyQuery = useQuery({
    queryKey: ["admin", "finance", "user-history", target.id],
    queryFn: () => fetchAccountWalletHistory(target.id),
  });

  const historyItems = historyQuery.data ?? [];
  const { totalInflow, totalOutflow } = useMemo(() => {
    let inflow = 0;
    let outflow = 0;
    historyItems.forEach((item) => {
      if (item.type === "credit") inflow += item.amount;
      else outflow += item.amount;
    });
    return { totalInflow: inflow, totalOutflow: outflow };
  }, [historyItems]);

  const handleExportStatementCsv = () => {
    exportCsvData(
      `statement_${target.name.replace(/\s+/g, "_")}_${target.id}.csv`,
      historyItems.map((h) => ({
        Timestamp: h.date,
        TransactionId: h.id,
        OrderRef: h.refOrder || "",
        Type: h.type.toUpperCase(),
        AmountINR: h.amount.toFixed(2),
        Description: h.reason,
        Status: h.status,
      }))
    );
    toast.success("Statement CSV exported.");
  };

  return (
    <Dialog open={Boolean(target)} onOpenChange={() => onClose()}>
      <DialogContent className="max-w-3xl bg-white border-[#e5e5e5]">
        <DialogHeader>
          <div className="flex items-center justify-between pr-6">
            <DialogTitle className="text-base font-semibold text-[#171717] flex items-center gap-2">
              <FileText className="size-4 text-[#286cf0]" />
              Account Wallet Statement
            </DialogTitle>
            <button
              type="button"
              onClick={handleExportStatementCsv}
              disabled={historyItems.length === 0}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-[#d5d7da] bg-white px-2.5 text-[11px] font-medium text-[#171717] hover:bg-[#fafafa] disabled:opacity-40 cursor-pointer"
            >
              <Download className="size-3.5 text-[#05ac5f]" />
              <span>Export CSV</span>
            </button>
          </div>
          <DialogDescription className="text-xs text-[#717680]">
            {target.name} ({target.role.toUpperCase()}) · {target.phone}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-2 text-xs">
          <div className="grid grid-cols-3 gap-3">
            <div className="rounded-lg border border-[#e5e5e5] bg-white p-3">
              <span className="text-[10px] font-semibold text-[#717680] uppercase">Balance</span>
              <p className="text-base font-semibold text-[#171717] tabular-nums">₹{target.balance.toFixed(2)}</p>
            </div>
            <div className="rounded-lg border border-[#abefc6] bg-[#ecfdf3] p-3">
              <span className="text-[10px] font-semibold text-[#027a48] uppercase">Credits</span>
              <p className="text-base font-semibold text-[#027a48] tabular-nums">+₹{totalInflow.toFixed(2)}</p>
            </div>
            <div className="rounded-lg border border-[#fecdca] bg-[#fef3f2] p-3">
              <span className="text-[10px] font-semibold text-[#b42318] uppercase">Debits</span>
              <p className="text-base font-semibold text-[#b42318] tabular-nums">-₹{totalOutflow.toFixed(2)}</p>
            </div>
          </div>

          <div className="rounded-lg border border-[#e5e5e5] overflow-hidden max-h-80 overflow-y-auto">
            {historyQuery.isLoading ? (
              <div className="py-8 text-center text-xs text-[#717680]">Loading statement...</div>
            ) : historyItems.length === 0 ? (
              <div className="py-8 text-center text-xs text-[#717680]">No wallet transactions found.</div>
            ) : (
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-[#fafafa] border-b border-[#e5e5e5] text-[10px] font-semibold uppercase text-[#717680] sticky top-0">
                  <tr>
                    <th className="py-2 px-3">Date</th>
                    <th className="py-2 px-3">Reference</th>
                    <th className="py-2 px-3">Amount</th>
                    <th className="py-2 px-3">Remarks</th>
                    <th className="py-2 px-3 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#f0f0f0]">
                  {historyItems.map((item) => (
                    <tr key={item.id} className="hover:bg-[#fafafa]">
                      <td className="py-2 px-3 font-mono text-[11px] text-[#717680] whitespace-nowrap">{item.date}</td>
                      <td className="py-2 px-3">
                        <span className="font-mono font-semibold text-[#171717] block">{item.id}</span>
                        {item.refOrder && <span className="text-[10px] text-[#717680] font-mono">#{item.refOrder}</span>}
                      </td>
                      <td className="py-2 px-3">
                        <span
                          className={`inline-flex rounded px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ${
                            item.type === "credit"
                              ? "bg-[#ecfdf3] text-[#027a48]"
                              : "bg-[#fef3f2] text-[#b42318]"
                          }`}
                        >
                          {item.type === "credit" ? "+" : "-"}₹{item.amount.toFixed(2)}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-[#171717] max-w-xs truncate" title={item.reason}>{item.reason}</td>
                      <td className="py-2 px-3 text-right text-[11px] font-medium text-[#027a48]">{item.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>

        <DialogFooter>
          <button type="button" onClick={onClose} className="inline-flex h-8 items-center rounded-md border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer">
            Close
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function BlockWalletDialog({ target, onClose }: { target: AccountWallet; onClose: () => void }) {
  const queryClient = useQueryClient();
  const isBlocked = target.status === "Blocked" || (target as any).isBlocked;
  const [reason, setReason] = useState(
    isBlocked ? "Administrative Restriction Lifted" : "Suspicious Order Fraud Activity"
  );

  const mutation = useMutation({
    mutationFn: () =>
      toggleWalletBlock({
        accountId: target.id,
        role: target.role,
        block: !isBlocked,
        reason,
      }),
    onSuccess: (res) => {
      toast.success(res.reason || (res.isBlocked ? "Wallet frozen." : "Wallet restored."));
      onClose();
      queryClient.invalidateQueries({ queryKey: ["admin", "finance", "all-wallets"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "finance", "transactions"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "finance", "kpis"] });
    },
    onError: (err: any) => toast.error(err?.message || "Failed to update wallet status."),
  });

  return (
    <Dialog open={Boolean(target)} onOpenChange={() => onClose()}>
      <DialogContent className="max-w-md bg-white border-[#e5e5e5]">
        <DialogHeader>
          <DialogTitle className="text-base font-semibold text-[#171717] flex items-center gap-2">
            {isBlocked ? <Unlock className="size-4 text-[#f59e0b]" /> : <Lock className="size-4 text-[#eb4137]" />}
            {isBlocked ? "Restore Wallet Access" : "Freeze Wallet Access"}
          </DialogTitle>
          <DialogDescription className="text-xs text-[#717680]">
            {target.name} ({target.role.toUpperCase()}) · ₹{target.balance.toFixed(2)}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-2 text-xs">
          <div className="space-y-1">
            <Label className="text-[11px] font-semibold text-[#171717]">Reason</Label>
            <Select value={reason} onValueChange={setReason}>
              <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                {isBlocked ? (
                  <>
                    <SelectItem value="Administrative Restriction Lifted">Administrative Restriction Lifted</SelectItem>
                    <SelectItem value="KYC Verification Completed">KYC Verification Completed</SelectItem>
                    <SelectItem value="Dispute Resolved Favorably">Dispute Resolved Favorably</SelectItem>
                  </>
                ) : (
                  <>
                    <SelectItem value="Suspicious Order Fraud Activity">Suspicious Order Fraud Activity</SelectItem>
                    <SelectItem value="Negative Cash Balance Default">Negative Cash Balance Default</SelectItem>
                    <SelectItem value="KYC Verification Non-Compliance">KYC Verification Non-Compliance</SelectItem>
                    <SelectItem value="Administrative Investigation">Administrative Investigation</SelectItem>
                  </>
                )}
              </SelectContent>
            </Select>
          </div>
        </div>

        <DialogFooter>
          <button type="button" onClick={onClose} className="inline-flex h-8 items-center rounded-md border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer">
            Cancel
          </button>
          <button
            type="button"
            onClick={() => mutation.mutate()}
            disabled={mutation.isPending}
            className={`inline-flex h-8 items-center rounded-md px-3 text-xs font-medium text-white disabled:opacity-50 cursor-pointer ${
              isBlocked ? "bg-[#05ac5f] hover:bg-[#048a4c]" : "bg-[#eb4137] hover:bg-[#d92d20]"
            }`}
          >
            {mutation.isPending ? "Processing..." : isBlocked ? "Restore Wallet" : "Confirm Freeze"}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function RejectRefundDialog({
  refund,
  isPending,
  onClose,
  onConfirm,
}: {
  refund: { id: string; refundNumber: string; amount: number } | null;
  isPending: boolean;
  onClose: () => void;
  onConfirm: (id: string, reason: string) => void;
}) {
  const [reason, setReason] = useState("Duplicate or invalid claim");

  return (
    <Dialog open={Boolean(refund)} onOpenChange={() => onClose()}>
      <DialogContent className="max-w-sm bg-white border-[#e5e5e5]">
        <DialogHeader>
          <DialogTitle className="text-base font-semibold text-[#171717]">Reject Refund Claim</DialogTitle>
          <DialogDescription className="text-xs text-[#717680]">
            {refund?.refundNumber} · ₹{refund?.amount?.toFixed(2)}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2 py-2 text-xs">
          <Label className="text-[11px] font-semibold text-[#171717]">Rejection Reason *</Label>
          <Input value={reason} onChange={(e) => setReason(e.target.value)} className="h-8 text-xs" />
        </div>
        <DialogFooter>
          <button type="button" onClick={onClose} className="inline-flex h-8 items-center rounded-md border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] cursor-pointer">
            Cancel
          </button>
          <button
            type="button"
            disabled={!reason.trim() || isPending || !refund}
            onClick={() => refund && onConfirm(refund.id, reason.trim())}
            className="inline-flex h-8 items-center rounded-md bg-[#eb4137] px-3 text-xs font-medium text-white hover:bg-[#d92d20] disabled:opacity-50 cursor-pointer"
          >
            {isPending ? "Rejecting..." : "Confirm Reject"}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function GlobalAdjustWalletDialog({
  open,
  onClose,
  wallets,
}: {
  open: boolean;
  onClose: () => void;
  wallets: AccountWallet[];
}) {
  const [selectedWallet, setSelectedWallet] = useState<AccountWallet | null>(null);
  const [pickerSearch, setPickerSearch] = useState("");

  const matchingWallets = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    if (!q) return wallets.slice(0, 8);
    return wallets
      .filter((w) => [w.name, w.phone, w.city, w.role, w.id].filter(Boolean).join(" ").toLowerCase().includes(q))
      .slice(0, 10);
  }, [wallets, pickerSearch]);

  const handleClose = () => {
    setSelectedWallet(null);
    setPickerSearch("");
    onClose();
  };

  return (
    <>
      <Dialog open={open && !selectedWallet} onOpenChange={handleClose}>
        <DialogContent className="max-w-md bg-white border-[#e5e5e5]">
          <DialogHeader>
            <DialogTitle className="text-base font-semibold text-[#171717] flex items-center gap-2">
              <PlusCircle className="size-4 text-[#286cf0]" />
              Select Account for Balance Adjustment
            </DialogTitle>
            <DialogDescription className="text-xs text-[#717680]">
              Pick Customer, Partner Store, or Delivery Captain.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2 text-xs">
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-[#717680]" />
              <Input
                placeholder="Search name, phone, city..."
                value={pickerSearch}
                onChange={(e) => setPickerSearch(e.target.value)}
                className="h-8 pl-8 text-xs"
                autoFocus
              />
            </div>

            <div className="space-y-1.5 max-h-64 overflow-y-auto">
              {matchingWallets.map((w) => (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => setSelectedWallet(w)}
                  className="w-full text-left flex items-center justify-between p-2.5 rounded-lg border border-[#e5e5e5] bg-white hover:bg-[#fafafa] hover:border-[#286cf0] cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="flex size-8 shrink-0 items-center justify-center rounded-md bg-[#eff4ff] text-[#286cf0]">
                      {w.role === "customer" ? <User className="size-4" /> : w.role === "partner" ? <Store className="size-4" /> : <Bike className="size-4" />}
                    </div>
                    <div className="min-w-0">
                      <p className="font-semibold text-xs text-[#171717] truncate">{w.name}</p>
                      <p className="text-[11px] text-[#717680] font-mono">
                        {w.phone} · <span className="uppercase">{w.role}</span>
                      </p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="font-semibold text-xs text-[#171717] tabular-nums">₹{w.balance.toFixed(2)}</span>
                  </div>
                </button>
              ))}
            </div>
          </div>

          <DialogFooter>
            <button type="button" onClick={handleClose} className="inline-flex h-8 items-center rounded-md border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer">
              Cancel
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {selectedWallet && (
        <AdjustBalanceDialog
          target={selectedWallet}
          onClose={() => {
            setSelectedWallet(null);
            handleClose();
          }}
        />
      )}
    </>
  );
}


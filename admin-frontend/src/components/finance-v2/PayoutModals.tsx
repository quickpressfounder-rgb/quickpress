import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { disburseFinanceV2Payout, recordFinanceV2CodDeposit } from "@/api/finance-v2";
import { useStaffPermissions } from "@/lib/rbac";
import { formatExactInr } from "./kpiMeta";

export function CycleStatusBadge({
  status,
  unlockDate,
  cycleDays,
  utr,
}: {
  status: string;
  unlockDate?: string;
  cycleDays?: number;
  utr?: string;
}) {
  const st = String(status || "IDLE").toUpperCase();
  if (st === "SETTLED" || st === "PAID") {
    return (
      <span className="inline-flex items-center gap-1 rounded-md border border-[#05ac5f]/30 bg-[#05ac5f]/8 px-2 py-0.5 text-[11px] font-semibold text-[#048a4c]">
        SETTLED{utr ? ` · ${utr}` : ""}
      </span>
    );
  }
  if (st === "COD_HOLD") {
    return (
      <span className="inline-flex items-center gap-1 rounded-md border border-[#eb4137]/30 bg-[#eb4137]/8 px-2 py-0.5 text-[11px] font-semibold text-[#eb4137]">
        COD FLOAT HOLD
      </span>
    );
  }
  if (st === "DUE_TODAY") {
    return (
      <span className="inline-flex items-center gap-1 rounded-md border border-[#286cf0]/30 bg-[#286cf0]/8 px-2 py-0.5 text-[11px] font-semibold text-[#286cf0]">
        DUE TODAY ({cycleDays || 7}d)
      </span>
    );
  }
  if (st === "OVERDUE_DUE") {
    return (
      <span className="inline-flex items-center gap-1 rounded-md border border-[#eb4137]/30 bg-[#eb4137]/8 px-2 py-0.5 text-[11px] font-semibold text-[#eb4137]">
        OVERDUE UNPAID ({cycleDays || 7}d)
      </span>
    );
  }
  if (st === "CYCLE_ACTIVE") {
    return (
      <span className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
        {unlockDate ? `IN ${cycleDays || 7}d · Unlocks ${unlockDate}` : `IN ${cycleDays || 7}d CYCLE`}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-md border border-[#e5e5e5] bg-[#fafafa] px-2 py-0.5 text-[11px] font-medium text-[#717680]">
      IDLE
    </span>
  );
}

export interface DisburseTarget {
  entityId: string;
  entityType: "partner" | "rider";
  name: string;
  amount: number;
  orderIds?: string[];
  notes?: string;
}

export function DisburseUtrModal({
  target,
  onClose,
}: {
  target: DisburseTarget | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const { canPay } = useStaffPermissions();
  const allowPay = canPay("finance-engine");
  const [utrInput, setUtrInput] = useState("");
  const [modeInput, setModeInput] = useState("IMPS");
  const [amountInput, setAmountInput] = useState(
    target ? String(target.amount || 0) : "0"
  );

  const disburseMutation = useMutation({
    mutationFn: (payload: Parameters<typeof disburseFinanceV2Payout>[0]) => {
      if (!allowPay) {
        return Promise.reject(new Error("Requires finance-engine:payment permission"));
      }
      return disburseFinanceV2Payout(payload);
    },
    onSuccess: () => {
      toast.success("Payout disbursed with Bank UTR and synced across ledger.");
      setUtrInput("");
      onClose();
      void queryClient.invalidateQueries({ queryKey: ["finance-v2"] });
      void queryClient.invalidateQueries({ queryKey: ["admin", "dashboard"] });
    },
    onError: (err: any) => toast.error(err?.message || "Failed to disburse payout"),
  });

  if (!target) return null;

  const finalAmount = Number(amountInput || target.amount || 0);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-md rounded-lg border border-[#e5e5e5] bg-white p-5 space-y-4 shadow-xl">
        <h3 className="text-base font-semibold text-[#171717]">
          Settle {target.entityType === "partner" ? "Partner" : "Captain"} Payout
        </h3>
        <p className="text-xs text-[#717680]">
          Recording bank payout for <strong className="text-[#171717]">{target.name}</strong> (Matured{" "}
          <strong className="text-[#05ac5f]">{formatExactInr(target.amount)}</strong>).
        </p>

        <div className="space-y-3">
          <div>
            <label className="block text-[11px] font-semibold uppercase text-[#717680] mb-1">
              Disbursal Amount (₹)
            </label>
            <input
              type="number"
              step="0.01"
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
              className="h-9 w-full rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-semibold tabular-nums text-[#171717]"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold uppercase text-[#717680] mb-1">
              Bank UTR / Transaction Ref
            </label>
            <input
              value={utrInput}
              onChange={(e) => setUtrInput(e.target.value)}
              placeholder="Enter bank UTR / UPI reference number"
              className="h-9 w-full rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-mono text-[#171717]"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold uppercase text-[#717680] mb-1">
              Transfer Rail
            </label>
            <select
              value={modeInput}
              onChange={(e) => setModeInput(e.target.value)}
              className="h-9 w-full rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-semibold text-[#171717]"
            >
              <option value="IMPS">IMPS</option>
              <option value="NEFT">NEFT</option>
              <option value="RTGS">RTGS</option>
              <option value="UPI">UPI</option>
              <option value="RAZORPAYX">RazorpayX</option>
            </select>
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="h-8 rounded-lg border border-[#d5d7da] px-3.5 text-xs font-medium text-[#171717] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!allowPay || !utrInput.trim() || finalAmount <= 0 || disburseMutation.isPending}
            onClick={() =>
              disburseMutation.mutate({
                entityId: target.entityId,
                entityType: target.entityType,
                amount: finalAmount,
                utr: utrInput.trim(),
                mode: modeInput,
                notes: target.notes || `${target.entityType === "partner" ? "7-Day" : "1-Day T+1"} Cycle Settlement`,
                ...(target.orderIds?.length ? { orderIds: target.orderIds } : {}),
              })
            }
            className="h-8 rounded-lg bg-[#286cf0] hover:bg-[#1f5ad1] px-4 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
          >
            {disburseMutation.isPending ? "Saving..." : "Confirm UTR Disbursal"}
          </button>
        </div>
      </div>
    </div>
  );
}

export interface CodDepositTarget {
  riderId: string;
  riderName: string;
  pendingCash: number;
}

export function RecordCodDepositModal({
  target,
  onClose,
}: {
  target: CodDepositTarget | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const { canPay } = useStaffPermissions();
  const allowPay = canPay("finance-engine");
  const [amountInput, setAmountInput] = useState(
    target ? String(target.pendingCash || 0) : "0"
  );
  const [modeInput, setModeInput] = useState("CASH_HUB");
  const [refInput, setRefInput] = useState("");
  const [notesInput, setNotesInput] = useState("Verified Captain COD deposit");

  const depositMut = useMutation({
    mutationFn: (payload: Parameters<typeof recordFinanceV2CodDeposit>[0]) => {
      if (!allowPay) {
        return Promise.reject(new Error("Requires finance-engine:payment permission"));
      }
      return recordFinanceV2CodDeposit(payload);
    },
    onSuccess: () => {
      toast.success("Captain COD deposit recorded and verified.");
      setRefInput("");
      onClose();
      void queryClient.invalidateQueries({ queryKey: ["finance-v2"] });
    },
    onError: (err: any) => toast.error(err?.message || "Failed to record COD deposit"),
  });

  if (!target) return null;

  const amt = Number(amountInput || 0);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-md rounded-lg border border-[#e5e5e5] bg-white p-5 space-y-4 shadow-xl">
        <h3 className="text-base font-semibold text-[#171717]">Record Captain COD Deposit</h3>
        <p className="text-xs text-[#717680]">
          Captain <strong className="text-[#171717]">{target.riderName}</strong> · Pending COD Cash in Hand:{" "}
          <strong className="text-[#eb4137]">{formatExactInr(target.pendingCash)}</strong>
        </p>

        <div className="space-y-3">
          <div>
            <label className="block text-[11px] font-semibold uppercase text-[#717680] mb-1">
              Deposited Amount (₹)
            </label>
            <input
              type="number"
              step="0.01"
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
              className="h-9 w-full rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-semibold tabular-nums text-[#171717]"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold uppercase text-[#717680] mb-1">
              Deposit Mode
            </label>
            <select
              value={modeInput}
              onChange={(e) => setModeInput(e.target.value)}
              className="h-9 w-full rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-semibold text-[#171717]"
            >
              <option value="CASH_HUB">Physical Cash Handover (Hub)</option>
              <option value="UPI">UPI Transfer</option>
              <option value="IMPS">Bank IMPS / NEFT</option>
              <option value="RAZORPAY_UPI">Razorpay Settlement</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold uppercase text-[#717680] mb-1">
              UTR / Receipt Ref (Optional for Cash Hub)
            </label>
            <input
              value={refInput}
              onChange={(e) => setRefInput(e.target.value)}
              placeholder="UTR / Hub slip number"
              className="h-9 w-full rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-mono text-[#171717]"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold uppercase text-[#717680] mb-1">
              Verification Notes
            </label>
            <input
              value={notesInput}
              onChange={(e) => setNotesInput(e.target.value)}
              className="h-9 w-full rounded-lg border border-[#d5d7da] bg-white px-3 text-xs text-[#171717]"
            />
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="h-8 rounded-lg border border-[#d5d7da] px-3.5 text-xs font-medium text-[#171717] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!allowPay || amt <= 0 || depositMut.isPending}
            onClick={() =>
              depositMut.mutate({
                riderId: target.riderId,
                amount: amt,
                mode: modeInput,
                ...(refInput.trim() ? { reference: refInput.trim() } : {}),
                notes: notesInput.trim(),
              })
            }
            className="h-8 rounded-lg bg-[#05ac5f] hover:bg-[#048a4c] px-4 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
          >
            {depositMut.isPending ? "Recording..." : "Verify & Clear Vault"}
          </button>
        </div>
      </div>
    </div>
  );
}


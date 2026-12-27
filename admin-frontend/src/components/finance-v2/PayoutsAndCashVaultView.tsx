import { useState } from "react";
import { useMutation, useQuery, useQueryClient, keepPreviousData } from "@tanstack/react-query";
import { Banknote, Building2, CheckCircle2, Landmark, Plus, Trash2, Truck } from "lucide-react";
import { toast } from "sonner";
import {
  addFinanceV2BankAccount,
  deleteFinanceV2BankAccount,
  disburseFinanceV2Payout,
  fetchFinanceV2Payouts,
  type FinanceV2Filters,
} from "@/api/finance-v2";
import { DEFAULT_FINANCE_FILTERS, FinanceGlobalFilterBar } from "./FinanceGlobalFilterBar";
import { useStaffPermissions } from "@/lib/rbac";

function formatInr(n: number | undefined) {
  const val = Number(n || 0);
  const abs = Math.abs(val).toLocaleString("en-IN", { maximumFractionDigits: 2 });
  return val < 0 ? `-₹${abs}` : `₹${abs}`;
}

export function PayoutsAndCashVaultView() {
  const queryClient = useQueryClient();
  const [filters, setFilters] = useState<FinanceV2Filters>(DEFAULT_FINANCE_FILTERS);
  const [subTab, setSubTab] = useState<"partners" | "riders" | "cod" | "banks">("partners");

  const [disburseTarget, setDisburseTarget] = useState<{
    entityId: string;
    entityType: "partner" | "rider";
    name: string;
    amount: number;
  } | null>(null);
  const [utrInput, setUtrInput] = useState("");
  const [modeInput, setModeInput] = useState("IMPS");

  const [showAddBank, setShowAddBank] = useState(false);
  const [bankForm, setBankForm] = useState({
    bankName: "",
    accountNumber: "",
    accountType: "CURRENT",
    branch: "",
    ifsc: "",
    balance: "0",
  });

  const payoutsQuery = useQuery({
    queryKey: ["finance-v2", "payouts", filters],
    queryFn: () => fetchFinanceV2Payouts(filters),
    placeholderData: keepPreviousData,
  });

  const { canPay } = useStaffPermissions();
  const allowPay = canPay("finance-engine");

  const disburseMutation = useMutation({
    mutationFn: (payload: Parameters<typeof disburseFinanceV2Payout>[0]) => {
      if (!allowPay) {
        return Promise.reject(new Error("Requires finance-engine:payment permission"));
      }
      return disburseFinanceV2Payout(payload);
    },
    onSuccess: () => {
      toast.success("Payout disbursed with Bank UTR and synced to ledger.");
      setDisburseTarget(null);
      setUtrInput("");
      void queryClient.invalidateQueries({ queryKey: ["finance-v2"] });
      void queryClient.invalidateQueries({ queryKey: ["admin", "dashboard"] });
    },
    onError: (err: any) => toast.error(err?.message || "Failed to disburse payout"),
  });

  const addBankMutation = useMutation({
    mutationFn: (payload: Parameters<typeof addFinanceV2BankAccount>[0]) => {
      if (!allowPay) {
        return Promise.reject(new Error("Requires finance-engine:payment permission"));
      }
      return addFinanceV2BankAccount(payload);
    },
    onSuccess: () => {
      toast.success("Corporate bank account added.");
      setShowAddBank(false);
      setBankForm({ bankName: "", accountNumber: "", accountType: "CURRENT", branch: "", ifsc: "", balance: "0" });
      void queryClient.invalidateQueries({ queryKey: ["finance-v2"] });
    },
    onError: (err: any) => toast.error(err?.message || "Could not add bank account"),
  });

  const deleteBankMutation = useMutation({
    mutationFn: (id: Parameters<typeof deleteFinanceV2BankAccount>[0]) => {
      if (!allowPay) {
        return Promise.reject(new Error("Requires finance-engine:payment permission"));
      }
      return deleteFinanceV2BankAccount(id);
    },
    onSuccess: () => {
      toast.success("Bank account removed.");
      void queryClient.invalidateQueries({ queryKey: ["finance-v2"] });
    },
    onError: (err: any) => toast.error(err?.message || "Could not remove bank account"),
  });

  const data = payoutsQuery.data;
  const partners: any[] = data?.partners || [];
  const riders: any[] = data?.riders || [];
  const codVault: any[] = data?.codVault || [];
  const bankAccounts: any[] = data?.bankAccounts || [];
  const partnerKpi = data?.summary?.partner;
  const riderKpi = data?.summary?.rider;
  const cashKpi = data?.summary?.cashBank;

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-bold tracking-tight text-[#171717]">
          Payouts, COD Vault &amp; Bank Accounts
        </h2>
      </div>

      <FinanceGlobalFilterBar filters={filters} onChange={setFilters} availableCities={[]} />

      {/* Top 3 Real Position Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-2xl border border-border bg-card p-4 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Partner Payouts
            </span>
            <Building2 className="size-4 text-muted-foreground" />
          </div>
          <p className="mt-1 text-2xl font-black text-foreground tabular-nums">
            {formatInr(partnerKpi?.amount)}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Paid: <strong className="text-primary">{formatInr(partnerKpi?.settledAmount)}</strong> · Pending:{" "}
            <strong className="text-amber-700">{formatInr(partnerKpi?.pendingAmount)}</strong>
          </p>
        </div>

        <div className="rounded-2xl border border-border bg-card p-4 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Rider Payouts (QuickPress Fleet)
            </span>
            <Truck className="size-4 text-muted-foreground" />
          </div>
          <p className="mt-1 text-2xl font-black text-foreground tabular-nums">
            {formatInr(riderKpi?.amount)}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Paid: <strong className="text-primary">{formatInr(riderKpi?.settledAmount)}</strong> · Pending:{" "}
            <strong className="text-amber-700">{formatInr(riderKpi?.pendingAmount)}</strong>
          </p>
        </div>

        <div className="rounded-2xl border border-border bg-card p-4 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Cash &amp; Bank Liquidity
            </span>
            <Landmark className="size-4 text-muted-foreground" />
          </div>
          <p className="mt-1 text-2xl font-black text-primary tabular-nums">
            {formatInr(cashKpi?.amount)}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Banks: <strong>{formatInr(cashKpi?.bankAccountsBalance)}</strong> · Escrow:{" "}
            <strong>{formatInr(cashKpi?.bankEscrowNet)}</strong> · Cash Vault:{" "}
            <strong>{formatInr(cashKpi?.cashInHand)}</strong>
          </p>
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-2">
        {[
          { id: "partners", label: `Partners (${partners.length})` },
          { id: "riders", label: `Captains (${riders.length})` },
          { id: "cod", label: `COD Cash Vault (${codVault.length})` },
          { id: "banks", label: `Bank Accounts (${bankAccounts.length})` },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSubTab(tab.id as any)}
            className={`rounded-xl px-3.5 py-2 text-xs font-bold transition-colors cursor-pointer ${
              subTab === tab.id
                ? "bg-secondary text-secondary-foreground"
                : "bg-card border border-border text-foreground hover:bg-accent hover:text-accent-foreground"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Partner Payables Table */}
      {subTab === "partners" && (
        <div className="rounded-2xl border border-[#e5e5e5] bg-white overflow-hidden shadow-2xs">
          <div className="overflow-x-auto">
            <table className="table-default">
              <thead>
                <tr>
                  <th>Partner Store</th>
                  <th>GST / Track</th>
                  <th className="text-right">Orders</th>
                  <th className="text-right">Gross GMV</th>
                  <th className="text-right">Commission + Tax</th>
                  <th className="text-right">Net Payable</th>
                  <th>Status / UTR</th>
                  <th className="text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {partners.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-8 text-center text-[#717680]">
                      No partner payout records available.
                    </td>
                  </tr>
                ) : (
                  partners.map((p) => {
                    const displayName = String(p.businessName || p.partnerName || p.name || "QuickPress Partner Store");
                    const isSettled = p.status === "PAID" || p.status === "SETTLED";
                    const grossSales = Number(p.grossRevenue ?? p.grossGmv ?? 0);
                    const totalDeductions =
                      Number(p.commissionDeducted ?? p.commission ?? 0) +
                      Number(p.commissionGst ?? 0) +
                      Number(p.tdsDeducted ?? p.tds ?? 0) +
                      Number(p.tcsDeducted ?? p.tcs ?? 0);
                    return (
                    <tr key={p.partnerId || p.id}>
                      <td>
                        <p className="font-bold text-[#171717]">{displayName}</p>
                        <p className="text-[11px] text-[#717680]">{p.city}</p>
                      </td>
                      <td className="text-[#171717]/80">
                        {p.gstRegistrationType || p.gstType || p.taxType || "Unregistered"}
                        {p.usesOwnRiders ? " · Own Fleet" : ""}
                      </td>
                      <td className="text-right tabular-nums">{p.orderCount || 0}</td>
                      <td className="text-right tabular-nums">{formatInr(grossSales)}</td>
                      <td className="text-right tabular-nums text-[#717680]">
                        {formatInr(totalDeductions)}
                      </td>
                      <td className="text-right tabular-nums font-black text-[#171717]">
                        {formatInr(p.netPayable)}
                      </td>
                      <td>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold border ${
                            isSettled
                              ? "bg-accent text-accent-foreground border-primary/25"
                              : "bg-amber-50 text-amber-800 border-amber-200"
                          }`}
                        >
                          {p.status}
                          {p.utr ? ` (${p.utr})` : ""}
                        </span>
                      </td>
                      <td className="text-right">
                        {!isSettled && Number(p.netPayable || 0) > 0 ? (
                          <button
                            type="button"
                            disabled={!allowPay}
                            title={!allowPay ? "Requires finance-engine:payment permission" : "Settle Partner Payout"}
                            onClick={() => {
                              if (!allowPay) {
                                toast.error("Requires finance-engine:payment permission");
                                return;
                              }
                              setDisburseTarget({
                                entityId: String(p.partnerId || p.id),
                                entityType: "partner",
                                name: displayName,
                                amount: Number(p.netPayable || 0),
                              });
                            }}
                            className="rounded-xl bg-primary hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed px-3 py-1.5 text-xs font-bold text-primary-foreground cursor-pointer"
                          >
                            Settle UTR
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#717680]">
                            <CheckCircle2 className="size-3.5 text-primary" />
                            Done
                          </span>
                        )}
                      </td>
                    </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Rider Payables Table */}
      {subTab === "riders" && (
        <div className="rounded-2xl border border-[#e5e5e5] bg-white overflow-hidden shadow-2xs">
          <div className="overflow-x-auto">
            <table className="table-default">
              <thead>
                <tr>
                  <th>Delivery Captain</th>
                  <th className="text-right">Trips</th>
                  <th className="text-right">Base + Surge</th>
                  <th className="text-right">Bonus</th>
                  <th className="text-right">Net Payable</th>
                  <th>Status / UTR</th>
                  <th className="text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {riders.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-[#717680]">
                      No rider payout records available.
                    </td>
                  </tr>
                ) : (
                  riders.map((r) => {
                    const isSettled = r.status === "PAID" || r.status === "SETTLED";
                    return (
                    <tr key={r.riderId || r.id}>
                      <td>
                        <p className="font-bold text-[#171717]">{r.riderName || r.name}</p>
                        <p className="text-[11px] text-[#717680]">{r.city}</p>
                      </td>
                      <td className="text-right tabular-nums">{r.tripCount || 0}</td>
                      <td className="text-right tabular-nums">
                        {formatInr((r.baseFare || 0) + (r.distanceSurge || 0))}
                      </td>
                      <td className="text-right tabular-nums">{formatInr(r.bonusAmount)}</td>
                      <td className="text-right tabular-nums font-black text-[#171717]">
                        {formatInr(r.netPayable)}
                      </td>
                      <td>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold border ${
                            isSettled
                              ? "bg-accent text-accent-foreground border-primary/25"
                              : "bg-amber-50 text-amber-800 border-amber-200"
                          }`}
                        >
                          {r.status}
                          {r.utr ? ` (${r.utr})` : ""}
                        </span>
                      </td>
                      <td className="text-right">
                        {!isSettled && Number(r.netPayable || 0) > 0 ? (
                          <button
                            type="button"
                            disabled={!allowPay}
                            title={!allowPay ? "Requires finance-engine:payment permission" : "Disburse Rider Payout"}
                            onClick={() => {
                              if (!allowPay) {
                                toast.error("Requires finance-engine:payment permission");
                                return;
                              }
                              setDisburseTarget({
                                entityId: String(r.riderId || r.id),
                                entityType: "rider",
                                name: String(r.riderName || r.name),
                                amount: Number(r.netPayable || 0),
                              });
                            }}
                            className="rounded-xl bg-primary hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed px-3 py-1.5 text-xs font-bold text-primary-foreground cursor-pointer"
                          >
                            Disburse UTR
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#717680]">
                            <CheckCircle2 className="size-3.5 text-primary" />
                            Done
                          </span>
                        )}
                      </td>
                    </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* COD Vault Table */}
      {subTab === "cod" && (
        <div className="rounded-2xl border border-[#e5e5e5] bg-white overflow-hidden shadow-2xs">
          <div className="overflow-x-auto">
            <table className="table-default">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Order ID</th>
                  <th>Captain</th>
                  <th className="text-right">Collected</th>
                  <th className="text-right">Deposited</th>
                  <th className="text-right">Pending Vault</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {codVault.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-[#717680]">
                      No COD cash collections logged in this timeframe.
                    </td>
                  </tr>
                ) : (
                  codVault.map((c) => (
                    <tr key={c.id}>
                      <td className="font-mono">{c.ymd}</td>
                      <td className="font-mono font-bold">{c.orderId}</td>
                      <td className="font-semibold">{c.riderName} ({c.city})</td>
                      <td className="text-right tabular-nums">{formatInr(c.collected)}</td>
                      <td className="text-right tabular-nums text-primary">{formatInr(c.deposited)}</td>
                      <td className="text-right tabular-nums font-bold">{formatInr(c.pending)}</td>
                      <td>{c.status}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Bank Accounts Panel */}
      {subTab === "banks" && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <button
              type="button"
              disabled={!allowPay}
              title={!allowPay ? "Requires finance-engine:payment permission" : "Add Corporate Bank Account"}
              onClick={() => {
                if (!allowPay) {
                  toast.error("Requires finance-engine:payment permission");
                  return;
                }
                setShowAddBank((v) => !v);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-secondary disabled:opacity-50 disabled:cursor-not-allowed px-3.5 py-2 text-xs font-bold text-secondary-foreground cursor-pointer"
            >
              <Plus className="size-3.5" />
              <span>Add Corporate Bank Account</span>
            </button>
          </div>

          {showAddBank && (
            <div className="rounded-2xl border border-border bg-card p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                placeholder="Bank Name (e.g. HDFC Current)"
                value={bankForm.bankName}
                onChange={(e) => setBankForm({ ...bankForm, bankName: e.target.value })}
                className="h-9 rounded-xl border border-border bg-background px-3 text-xs"
              />
              <input
                placeholder="Account Number"
                value={bankForm.accountNumber}
                onChange={(e) => setBankForm({ ...bankForm, accountNumber: e.target.value })}
                className="h-9 rounded-xl border border-border bg-background px-3 text-xs"
              />
              <input
                placeholder="IFSC Code"
                value={bankForm.ifsc}
                onChange={(e) => setBankForm({ ...bankForm, ifsc: e.target.value })}
                className="h-9 rounded-xl border border-border bg-background px-3 text-xs"
              />
              <input
                placeholder="Branch"
                value={bankForm.branch}
                onChange={(e) => setBankForm({ ...bankForm, branch: e.target.value })}
                className="h-9 rounded-xl border border-border bg-background px-3 text-xs"
              />
              <input
                type="number"
                placeholder="Opening Balance (₹)"
                value={bankForm.balance}
                onChange={(e) => setBankForm({ ...bankForm, balance: e.target.value })}
                className="h-9 rounded-xl border border-border bg-background px-3 text-xs"
              />
              <button
                type="button"
                onClick={() =>
                  addBankMutation.mutate({
                    ...bankForm,
                    balance: Number(bankForm.balance || 0),
                  })
                }
                disabled={!bankForm.bankName || addBankMutation.isPending}
                className="h-9 rounded-xl bg-primary text-primary-foreground text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                Save Account
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {bankAccounts.length === 0 ? (
              <div className="col-span-full rounded-2xl border border-border bg-card p-8 text-center text-xs text-muted-foreground">
                No corporate bank accounts configured yet. Add one above to include it in Cash &amp; Bank totals.
              </div>
            ) : (
              bankAccounts.map((acc) => (
                <div
                  key={acc.id}
                  className="rounded-2xl border border-border bg-card p-4 flex items-center justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <Banknote className="size-4 text-primary" />
                      <p className="text-sm font-black text-foreground">{acc.bankName}</p>
                    </div>
                    <p className="text-xs text-muted-foreground mt-1 font-mono">
                      {acc.accountNumber} · IFSC {acc.ifsc}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-base font-black text-foreground tabular-nums">
                      {formatInr(acc.balance)}
                    </span>
                    <button
                      type="button"
                      disabled={!allowPay}
                      title={!allowPay ? "Requires finance-engine:payment permission" : "Remove Bank Account"}
                      onClick={() => {
                        if (!allowPay) {
                          toast.error("Requires finance-engine:payment permission");
                          return;
                        }
                        deleteBankMutation.mutate(acc.id);
                      }}
                      className="p-1.5 rounded-lg border border-border text-muted-foreground hover:text-destructive disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* UTR Disbursal Modal */}
      {disburseTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-2xl border border-border bg-background p-5 space-y-4 shadow-xl">
            <h3 className="text-base font-black text-foreground">
              Settle {disburseTarget.entityType === "partner" ? "Partner" : "Captain"} Payout
            </h3>
            <p className="text-xs text-muted-foreground">
              Recording real bank payout for <strong>{disburseTarget.name}</strong> of{" "}
              <strong className="text-primary">{formatInr(disburseTarget.amount)}</strong>.
            </p>
            <div className="space-y-3">
              <div>
                <label className="block text-[11px] font-bold uppercase text-muted-foreground mb-1">
                  Bank UTR / Transaction Ref
                </label>
                <input
                  value={utrInput}
                  onChange={(e) => setUtrInput(e.target.value)}
                  placeholder="Enter bank UTR reference number"
                  className="h-9 w-full rounded-xl border border-input bg-background px-3 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase text-muted-foreground mb-1">
                  Transfer Rail
                </label>
                <select
                  value={modeInput}
                  onChange={(e) => setModeInput(e.target.value)}
                  className="h-9 w-full rounded-xl border border-input bg-background px-3 text-xs font-semibold"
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
                onClick={() => setDisburseTarget(null)}
                className="h-9 rounded-xl border border-border px-3.5 text-xs font-bold text-foreground cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!utrInput.trim() || disburseMutation.isPending}
                onClick={() =>
                  disburseMutation.mutate({
                    entityId: disburseTarget.entityId,
                    entityType: disburseTarget.entityType,
                    amount: disburseTarget.amount,
                    utr: utrInput.trim(),
                    mode: modeInput,
                  })
                }
                className="h-9 rounded-xl bg-primary hover:bg-primary/90 px-4 text-xs font-bold text-primary-foreground disabled:opacity-50 cursor-pointer"
              >
                Confirm UTR Disbursal
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}


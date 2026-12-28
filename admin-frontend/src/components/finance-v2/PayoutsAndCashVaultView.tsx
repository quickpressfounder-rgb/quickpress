import { useState } from "react";
import { useMutation, useQuery, useQueryClient, keepPreviousData } from "@tanstack/react-query";
import {
  Banknote,
  Building2,
  CheckCircle2,
  Download,
  Landmark,
  Plus,
  RefreshCw,
  Trash2,
  Truck,
} from "lucide-react";
import { toast } from "sonner";
import {
  addFinanceV2BankAccount,
  deleteFinanceV2BankAccount,
  disburseFinanceV2Payout,
  fetchFinanceV2Payouts,
  type FinanceV2Filters,
} from "@/api/finance-v2";
import { PageHeaderBar, PanelCard, TappableKpiTile } from "@/components/layout/PagePrimitives";
import { useStaffPermissions } from "@/lib/rbac";
import { DEFAULT_FINANCE_FILTERS, FinanceGlobalFilterBar } from "./FinanceGlobalFilterBar";
import { downloadFinanceCsv, formatExactInr } from "./kpiMeta";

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
      setBankForm({
        bankName: "",
        accountNumber: "",
        accountType: "CURRENT",
        branch: "",
        ifsc: "",
        balance: "0",
      });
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

  const handleExportActiveSubTab = () => {
    const stamp = new Date().toISOString().slice(0, 10);
    if (subTab === "partners") {
      downloadFinanceCsv(
        `QuickPress_Partner_Payouts_${stamp}.csv`,
        ["Partner Store", "City", "GST / Track", "Orders", "Gross GMV", "Commission+Tax", "Net Payable", "Status", "UTR"],
        partners.map((p) => [
          p.businessName || p.partnerName || p.name,
          p.city,
          p.gstRegistrationType || p.gstType || p.taxType || "Unregistered",
          p.orderCount || 0,
          Number(p.grossRevenue ?? p.grossGmv ?? 0),
          Number(p.commissionDeducted ?? p.commission ?? 0) +
            Number(p.commissionGst ?? 0) +
            Number(p.tdsDeducted ?? p.tds ?? 0) +
            Number(p.tcsDeducted ?? p.tcs ?? 0),
          Number(p.netPayable || 0),
          p.status,
          p.utr || "",
        ])
      );
    } else if (subTab === "riders") {
      downloadFinanceCsv(
        `QuickPress_Captain_Payouts_${stamp}.csv`,
        ["Captain", "City", "Trips", "Base+Surge", "Bonus", "Net Payable", "Status", "UTR"],
        riders.map((r) => [
          r.riderName || r.name,
          r.city,
          r.tripCount || 0,
          Number(r.baseFare || 0) + Number(r.distanceSurge || 0),
          Number(r.bonusAmount || 0),
          Number(r.netPayable || 0),
          r.status,
          r.utr || "",
        ])
      );
    } else if (subTab === "cod") {
      downloadFinanceCsv(
        `QuickPress_COD_Vault_${stamp}.csv`,
        ["Date", "Order ID", "Captain", "City", "Collected", "Deposited", "Pending Vault", "Status"],
        codVault.map((c) => [c.ymd, c.orderId, c.riderName, c.city, c.collected, c.deposited, c.pending, c.status])
      );
    }
  };

  return (
    <div className="space-y-4">
      <PageHeaderBar
        eyebrow="Treasury & UTR Settlement"
        title="Payouts, COD Vault & Bank Accounts"
        actions={
          <>
            <button
              type="button"
              onClick={() => void payoutsQuery.refetch()}
              className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
            >
              <RefreshCw
                className={`size-3.5 ${payoutsQuery.isFetching ? "animate-spin text-[#286cf0]" : ""}`}
              />
              <span>Refresh</span>
            </button>
            {subTab !== "banks" && (
              <button
                type="button"
                onClick={handleExportActiveSubTab}
                className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
              >
                <Download className="size-3.5" />
                <span>Export CSV</span>
              </button>
            )}
          </>
        }
      />

      <FinanceGlobalFilterBar
        filters={filters}
        onChange={setFilters}
        availableCities={data?.availableCities || []}
        availableAreas={data?.availableAreas || []}
        availablePincodes={data?.availablePincodes || []}
        availablePartners={data?.availablePartners || []}
        availableRiders={data?.availableRiders || []}
      />

      {/* Top 3 Real Position Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <TappableKpiTile
          label="Partner Payouts"
          icon={<Building2 className="size-4" />}
          active={subTab === "partners"}
          value={formatExactInr(partnerKpi?.amount)}
          subtext={
            <span>
              Paid <strong className="text-[#05ac5f]">{formatExactInr(partnerKpi?.settledAmount)}</strong> · Pend{" "}
              <strong className="text-amber-700">{formatExactInr(partnerKpi?.pendingAmount)}</strong>
            </span>
          }
          onClick={() => setSubTab("partners")}
        />

        <TappableKpiTile
          label="Rider Payouts (QuickPress Fleet)"
          icon={<Truck className="size-4" />}
          active={subTab === "riders"}
          value={formatExactInr(riderKpi?.amount)}
          subtext={
            <span>
              Paid <strong className="text-[#05ac5f]">{formatExactInr(riderKpi?.settledAmount)}</strong> · Pend{" "}
              <strong className="text-amber-700">{formatExactInr(riderKpi?.pendingAmount)}</strong>
            </span>
          }
          onClick={() => setSubTab("riders")}
        />

        <TappableKpiTile
          label="Cash & Bank Liquidity"
          icon={<Landmark className="size-4" />}
          tone="primary"
          active={subTab === "cod" || subTab === "banks"}
          value={formatExactInr(cashKpi?.amount)}
          subtext={
            <span>
              Banks {formatExactInr(cashKpi?.bankAccountsBalance)} · Escrow {formatExactInr(cashKpi?.bankEscrowNet)} · Cash{" "}
              {formatExactInr(cashKpi?.cashInHand)}
            </span>
          }
          onClick={() => setSubTab("banks")}
        />
      </div>

      {/* Eyris Sub-navigation */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-[#e5e5e5] pb-2.5">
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
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
              subTab === tab.id
                ? "bg-[#286cf0] text-white"
                : "bg-white border border-[#e5e5e5] text-[#171717] hover:border-[#d5d7da]"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Partner Payables Table */}
      {subTab === "partners" && (
        <PanelCard title="Partner Store Payables">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#e5e5e5] bg-[#fafafa] text-[#717680] font-semibold">
                <tr>
                  <th className="py-2.5 px-3">Partner Store</th>
                  <th className="py-2.5 px-3">GST / Track</th>
                  <th className="py-2.5 px-3 text-right">Orders</th>
                  <th className="py-2.5 px-3 text-right">Gross GMV</th>
                  <th className="py-2.5 px-3 text-right">Commission + Tax</th>
                  <th className="py-2.5 px-3 text-right">Net Payable</th>
                  <th className="py-2.5 px-3">Status / UTR</th>
                  <th className="py-2.5 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e5e5e5]/70">
                {partners.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-8 text-center text-[#717680]">
                      No partner payout records available.
                    </td>
                  </tr>
                ) : (
                  partners.map((p) => {
                    const displayName = String(
                      p.businessName || p.partnerName || p.name || "QuickPress Partner Store"
                    );
                    const isSettled = p.status === "PAID" || p.status === "SETTLED";
                    const grossSales = Number(p.grossRevenue ?? p.grossGmv ?? 0);
                    const totalDeductions =
                      Number(p.commissionDeducted ?? p.commission ?? 0) +
                      Number(p.commissionGst ?? 0) +
                      Number(p.tdsDeducted ?? p.tds ?? 0) +
                      Number(p.tcsDeducted ?? p.tcs ?? 0);
                    return (
                      <tr key={p.partnerId || p.id} className="hover:bg-[#fafafa]">
                        <td className="py-2.5 px-3">
                          <p className="font-semibold text-[#171717]">{displayName}</p>
                          <p className="text-[11px] text-[#717680]">{p.city}</p>
                        </td>
                        <td className="py-2.5 px-3 text-[#717680]">
                          {p.gstRegistrationType || p.gstType || p.taxType || "Unregistered"}
                          {p.usesOwnRiders ? " · Own Fleet" : ""}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-[#717680]">
                          {p.orderCount || 0}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-[#171717]">
                          {formatExactInr(grossSales)}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-[#717680]">
                          {formatExactInr(totalDeductions)}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-[#171717]">
                          {formatExactInr(p.netPayable)}
                        </td>
                        <td className="py-2.5 px-3">
                          <span
                            className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold border ${
                              isSettled
                                ? "bg-[#05ac5f]/8 text-[#048a4c] border-[#05ac5f]/30"
                                : "bg-amber-50 text-amber-800 border-amber-200"
                            }`}
                          >
                            {p.status}
                            {p.utr ? ` (${p.utr})` : ""}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          {!isSettled && Number(p.netPayable || 0) > 0 ? (
                            <button
                              type="button"
                              disabled={!allowPay}
                              title={
                                !allowPay
                                  ? "Requires finance-engine:payment permission"
                                  : "Settle Partner Payout"
                              }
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
                              className="rounded-lg bg-[#286cf0] hover:bg-[#1f5ad1] disabled:opacity-50 disabled:cursor-not-allowed px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                            >
                              Settle UTR
                            </button>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#717680]">
                              <CheckCircle2 className="size-3.5 text-[#05ac5f]" />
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
        </PanelCard>
      )}

      {/* Rider Payables Table */}
      {subTab === "riders" && (
        <PanelCard title="Delivery Captain Payables">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#e5e5e5] bg-[#fafafa] text-[#717680] font-semibold">
                <tr>
                  <th className="py-2.5 px-3">Delivery Captain</th>
                  <th className="py-2.5 px-3 text-right">Trips</th>
                  <th className="py-2.5 px-3 text-right">Base + Surge</th>
                  <th className="py-2.5 px-3 text-right">Bonus</th>
                  <th className="py-2.5 px-3 text-right">Net Payable</th>
                  <th className="py-2.5 px-3">Status / UTR</th>
                  <th className="py-2.5 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e5e5e5]/70">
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
                      <tr key={r.riderId || r.id} className="hover:bg-[#fafafa]">
                        <td className="py-2.5 px-3">
                          <p className="font-semibold text-[#171717]">
                            {r.riderName || r.name}
                          </p>
                          <p className="text-[11px] text-[#717680]">{r.city}</p>
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-[#717680]">
                          {r.tripCount || 0}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-[#171717]">
                          {formatExactInr((r.baseFare || 0) + (r.distanceSurge || 0))}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-[#717680]">
                          {formatExactInr(r.bonusAmount)}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-[#171717]">
                          {formatExactInr(r.netPayable)}
                        </td>
                        <td className="py-2.5 px-3">
                          <span
                            className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold border ${
                              isSettled
                                ? "bg-[#05ac5f]/8 text-[#048a4c] border-[#05ac5f]/30"
                                : "bg-amber-50 text-amber-800 border-amber-200"
                            }`}
                          >
                            {r.status}
                            {r.utr ? ` (${r.utr})` : ""}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          {!isSettled && Number(r.netPayable || 0) > 0 ? (
                            <button
                              type="button"
                              disabled={!allowPay}
                              title={
                                !allowPay
                                  ? "Requires finance-engine:payment permission"
                                  : "Disburse Rider Payout"
                              }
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
                              className="rounded-lg bg-[#286cf0] hover:bg-[#1f5ad1] disabled:opacity-50 disabled:cursor-not-allowed px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                            >
                              Disburse UTR
                            </button>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#717680]">
                              <CheckCircle2 className="size-3.5 text-[#05ac5f]" />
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
        </PanelCard>
      )}

      {/* COD Vault Table */}
      {subTab === "cod" && (
        <PanelCard title="COD Cash Vault Reconciliation">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#e5e5e5] bg-[#fafafa] text-[#717680] font-semibold">
                <tr>
                  <th className="py-2.5 px-3">Date</th>
                  <th className="py-2.5 px-3">Order ID</th>
                  <th className="py-2.5 px-3">Captain</th>
                  <th className="py-2.5 px-3 text-right">Collected</th>
                  <th className="py-2.5 px-3 text-right">Deposited</th>
                  <th className="py-2.5 px-3 text-right">Pending Vault</th>
                  <th className="py-2.5 px-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e5e5e5]/70">
                {codVault.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-[#717680]">
                      No COD cash collections logged in this timeframe.
                    </td>
                  </tr>
                ) : (
                  codVault.map((c) => (
                    <tr key={c.id} className="hover:bg-[#fafafa]">
                      <td className="py-2.5 px-3 font-mono text-[#717680]">{c.ymd}</td>
                      <td className="py-2.5 px-3 font-mono font-semibold text-[#171717]">
                        {c.orderId}
                      </td>
                      <td className="py-2.5 px-3 font-medium text-[#171717]">
                        {c.riderName} ({c.city})
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-[#171717]">
                        {formatExactInr(c.collected)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-[#05ac5f]">
                        {formatExactInr(c.deposited)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-[#171717]">
                        {formatExactInr(c.pending)}
                      </td>
                      <td className="py-2.5 px-3 text-[#717680]">{c.status}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </PanelCard>
      )}

      {/* Bank Accounts Panel */}
      {subTab === "banks" && (
        <PanelCard
          title="Corporate Bank Accounts"
          actions={
            <button
              type="button"
              disabled={!allowPay}
              title={
                !allowPay
                  ? "Requires finance-engine:payment permission"
                  : "Add Corporate Bank Account"
              }
              onClick={() => {
                if (!allowPay) {
                  toast.error("Requires finance-engine:payment permission");
                  return;
                }
                setShowAddBank((v) => !v);
              }}
              className="inline-flex items-center gap-1.5 h-8 rounded-lg bg-[#171717] disabled:opacity-50 disabled:cursor-not-allowed px-3 text-xs font-semibold text-white cursor-pointer"
            >
              <Plus className="size-3.5" />
              <span>Add Corporate Bank Account</span>
            </button>
          }
        >
          <div className="space-y-4">
            {showAddBank && (
              <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-4 grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <input
                  placeholder="Bank Name (e.g. HDFC Current)"
                  value={bankForm.bankName}
                  onChange={(e) => setBankForm({ ...bankForm, bankName: e.target.value })}
                  className="h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs text-[#171717]"
                />
                <input
                  placeholder="Account Number"
                  value={bankForm.accountNumber}
                  onChange={(e) => setBankForm({ ...bankForm, accountNumber: e.target.value })}
                  className="h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs text-[#171717]"
                />
                <input
                  placeholder="IFSC Code"
                  value={bankForm.ifsc}
                  onChange={(e) => setBankForm({ ...bankForm, ifsc: e.target.value })}
                  className="h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs text-[#171717]"
                />
                <input
                  placeholder="Branch"
                  value={bankForm.branch}
                  onChange={(e) => setBankForm({ ...bankForm, branch: e.target.value })}
                  className="h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs text-[#171717]"
                />
                <input
                  type="number"
                  placeholder="Opening Balance (₹)"
                  value={bankForm.balance}
                  onChange={(e) => setBankForm({ ...bankForm, balance: e.target.value })}
                  className="h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs text-[#171717]"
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
                  className="h-8 rounded-lg bg-[#286cf0] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  Save Account
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {bankAccounts.length === 0 ? (
                <div className="col-span-full rounded-lg border border-dashed border-[#e5e5e5] bg-[#fafafa] p-8 text-center text-xs text-[#717680]">
                  No corporate bank accounts configured yet. Add one above to include it in Cash &amp; Bank totals.
                </div>
              ) : (
                bankAccounts.map((acc) => (
                  <div
                    key={acc.id}
                    className="rounded-lg border border-[#e5e5e5] bg-white p-4 flex items-center justify-between gap-3"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <Banknote className="size-4 text-[#286cf0]" />
                        <p className="text-sm font-semibold text-[#171717]">{acc.bankName}</p>
                      </div>
                      <p className="text-xs text-[#717680] mt-1 font-mono">
                        {acc.accountNumber} · IFSC {acc.ifsc}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-base font-semibold text-[#171717] tabular-nums">
                        {formatExactInr(acc.balance)}
                      </span>
                      <button
                        type="button"
                        disabled={!allowPay}
                        title={
                          !allowPay
                            ? "Requires finance-engine:payment permission"
                            : "Remove Bank Account"
                        }
                        onClick={() => {
                          if (!allowPay) {
                            toast.error("Requires finance-engine:payment permission");
                            return;
                          }
                          deleteBankMutation.mutate(acc.id);
                        }}
                        className="p-1.5 rounded-lg border border-[#d5d7da] text-[#717680] hover:text-[#eb4137] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </PanelCard>
      )}

      {/* UTR Disbursal Modal */}
      {disburseTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-lg border border-[#e5e5e5] bg-white p-5 space-y-4 shadow-xl">
            <h3 className="text-base font-semibold text-[#171717]">
              Settle {disburseTarget.entityType === "partner" ? "Partner" : "Captain"} Payout
            </h3>
            <p className="text-xs text-[#717680]">
              Recording real bank payout for{" "}
              <strong className="text-[#171717]">{disburseTarget.name}</strong> of{" "}
              <strong className="text-[#05ac5f]">{formatExactInr(disburseTarget.amount)}</strong>.
            </p>
            <div className="space-y-3">
              <div>
                <label className="block text-[11px] font-semibold uppercase text-[#717680] mb-1">
                  Bank UTR / Transaction Ref
                </label>
                <input
                  value={utrInput}
                  onChange={(e) => setUtrInput(e.target.value)}
                  placeholder="Enter bank UTR reference number"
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
                onClick={() => setDisburseTarget(null)}
                className="h-8 rounded-lg border border-[#d5d7da] px-3.5 text-xs font-medium text-[#171717] cursor-pointer"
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
                className="h-8 rounded-lg bg-[#286cf0] hover:bg-[#1f5ad1] px-4 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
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

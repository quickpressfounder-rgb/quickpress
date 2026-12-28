import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient, keepPreviousData } from "@tanstack/react-query";
import {
  Banknote,
  Building2,
  CalendarCheck2,
  CheckCircle2,
  Download,
  ExternalLink,
  Landmark,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Truck,
  Vault,
} from "lucide-react";
import { toast } from "sonner";
import {
  addFinanceV2BankAccount,
  deleteFinanceV2BankAccount,
  fetchFinanceV2Payouts,
  type FinanceCodDepositEvent,
  type FinancePartnerRosterRow,
  type FinanceRiderCodSummary,
  type FinanceRiderRosterRow,
  type FinanceV2Filters,
} from "@/api/finance-v2";
import { PageHeaderBar, PanelCard, TappableKpiTile } from "@/components/layout/PagePrimitives";
import { useStaffPermissions } from "@/lib/rbac";
import { DEFAULT_FINANCE_FILTERS, FinanceGlobalFilterBar } from "./FinanceGlobalFilterBar";
import { downloadFinanceCsv, formatExactInr } from "./kpiMeta";
import {
  CycleStatusBadge,
  DisburseUtrModal,
  RecordCodDepositModal,
  type CodDepositTarget,
  type DisburseTarget,
} from "./PayoutModals";

export function PayoutsAndCashVaultView() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [filters, setFilters] = useState<FinanceV2Filters>(DEFAULT_FINANCE_FILTERS);
  const [subTab, setSubTab] = useState<"partners" | "riders" | "cod" | "banks">("partners");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "DUE_TODAY" | "CYCLE_ACTIVE" | "SETTLED">("all");
  const [activeOnly, setActiveOnly] = useState<boolean>(true);

  const [disburseTarget, setDisburseTarget] = useState<DisburseTarget | null>(null);
  const [codTarget, setCodTarget] = useState<CodDepositTarget | null>(null);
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
  const allPartners: FinancePartnerRosterRow[] = data?.partners || [];
  const allRiders: FinanceRiderRosterRow[] = data?.riders || [];
  const codVault: any[] = data?.codVault || [];
  const codDeposits: FinanceCodDepositEvent[] = data?.codDepositEvents || [];
  const riderCodSummary: FinanceRiderCodSummary[] = data?.riderCodSummary || [];
  const bankAccounts: any[] = data?.bankAccounts || [];

  const partnerKpi = data?.summary?.partner;
  const riderKpi = data?.summary?.rider;
  const cashKpi = data?.summary?.cashBank;
  const todayKpi = data?.summary?.todayPayouts;
  const codKpi = data?.summary?.codVault;

  const q = search.trim().toLowerCase();

  const partners = allPartners.filter((p) => {
    if (activeOnly && !p.hasActivity) return false;
    if (statusFilter === "DUE_TODAY" && p.status !== "DUE_TODAY" && p.status !== "OVERDUE_DUE") return false;
    if (statusFilter !== "all" && statusFilter !== "DUE_TODAY" && p.status !== statusFilter) return false;
    if (q) {
      const hay = `${p.businessName} ${p.partnerId} ${p.ownerName} ${p.phone} ${p.city} ${p.area} ${p.utr}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const riders = allRiders.filter((r) => {
    if (activeOnly && !r.hasActivity) return false;
    if (statusFilter === "DUE_TODAY" && r.status !== "DUE_TODAY" && r.status !== "OVERDUE_DUE") return false;
    if (statusFilter !== "all" && statusFilter !== "DUE_TODAY" && r.status !== statusFilter) return false;
    if (q) {
      const hay = `${r.riderName} ${r.riderId} ${r.phone} ${r.city} ${r.vehicle} ${r.utr}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const handleExportActiveSubTab = () => {
    const stamp = new Date().toISOString().slice(0, 10);
    if (subTab === "partners") {
      downloadFinanceCsv(
        `QuickPress_Partner_Payouts_${stamp}.csv`,
        ["Partner Store", "ID", "Phone", "City", "Bank / UPI", "IFSC", "Orders", "GMV", "Deductions", "Overdue Unpaid", "Due Today", "In 7d Cycle", "Total Net Payable", "Paid To Date", "Status", "UTR"],
        partners.map((p) => [
          p.businessName,
          p.partnerId,
          p.phone,
          p.city,
          p.bankDetails.upiId || `${p.bankDetails.bankName} ${p.bankDetails.accountNumberMasked}`,
          p.bankDetails.ifsc || "",
          p.orderCount,
          p.grossRevenue,
          Number(p.commissionDeducted + p.commissionGst + p.tdsDeducted + p.tcsDeducted).toFixed(2),
          p.overdueBacklog ?? 0,
          p.dueStrictlyToday ?? 0,
          p.accruingPayable,
          p.netPayable,
          p.settledAmount,
          p.status,
          p.utr || "",
        ])
      );
    } else if (subTab === "riders") {
      downloadFinanceCsv(
        `QuickPress_Captain_Payouts_${stamp}.csv`,
        ["Captain", "ID", "Phone", "City", "Bank / UPI", "Trips", "Overdue Unpaid", "Due Today", "In 1d Cycle", "Total Net Payable", "COD Pending", "Status", "UTR"],
        riders.map((r) => [
          r.riderName,
          r.riderId,
          r.phone,
          r.city,
          r.bankDetails.upiId || `${r.bankDetails.bankName} ${r.bankDetails.accountNumberMasked}`,
          r.tripCount,
          r.overdueBacklog ?? 0,
          r.dueStrictlyToday ?? 0,
          r.accruingPayable,
          r.netPayable,
          r.codPendingCash,
          r.status,
          r.utr || "",
        ])
      );
    } else if (subTab === "cod") {
      downloadFinanceCsv(
        `QuickPress_COD_Vault_${stamp}.csv`,
        ["Date", "Order ID", "Captain", "City", "Collected", "Deposited", "Pending Cash", "Status"],
        codVault.map((c) => [c.ymd, c.orderCode || c.orderId, c.riderName, c.city, c.collected, c.deposited, c.pending, c.status])
      );
    }
  };

  return (
    <div className="space-y-4">
      <PageHeaderBar
        eyebrow="7-Day Partners · 1-Day T+1 Captains · COD Vault"
        title="Payouts, COD Deposits & Bank Accounts"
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
            <button
              type="button"
              onClick={() => void navigate({ to: "/finance-engine/today-payouts" as any })}
              className="inline-flex items-center gap-1.5 h-8 rounded-lg bg-[#286cf0] hover:bg-[#1f5ad1] px-3 text-xs font-semibold text-white cursor-pointer"
            >
              <CalendarCheck2 className="size-3.5" />
              <span>Today Payouts Queue</span>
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

      {/* Top 5 Equal Treasury Tiles (Single-Source Parity with One-View!) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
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
          label="Captain Payouts"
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
          label="Today Payouts Due"
          icon={<CalendarCheck2 className="size-4" />}
          tone={Number(todayKpi?.amount || 0) > 0 ? "primary" : "default"}
          value={formatExactInr(todayKpi?.amount)}
          subtext={todayKpi?.subtext || "7d Partners · 1d Captains"}
          onClick={() => void navigate({ to: "/finance-engine/today-payouts" as any })}
        />
        <TappableKpiTile
          label="COD Cash Vault Pending"
          icon={<Vault className="size-4" />}
          tone={Number(codKpi?.amount || 0) > 0 ? "warning" : "default"}
          active={subTab === "cod"}
          value={formatExactInr(codKpi?.amount)}
          subtext={codKpi?.subtext || "Collected vs Deposited"}
          onClick={() => setSubTab("cod")}
        />
        <TappableKpiTile
          label="Cash & Bank Liquidity"
          icon={<Landmark className="size-4" />}
          active={subTab === "banks"}
          value={formatExactInr(cashKpi?.amount)}
          subtext={`Escrow ${formatExactInr(cashKpi?.bankEscrowNet)} · Banks ${formatExactInr(cashKpi?.bankAccountsBalance)}`}
          onClick={() => setSubTab("banks")}
        />
      </div>

      {/* Sub-Tabs + Live Search + Status Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e5e5e5] pb-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: "partners", label: `Partners (${partners.length})` },
            { id: "riders", label: `Captains (${riders.length})` },
            { id: "cod", label: `COD Cash Vault (${riderCodSummary.length})` },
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

        {(subTab === "partners" || subTab === "riders") && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-0.5">
              {[
                { id: "all", label: "All" },
                { id: "DUE_TODAY", label: "Due Today" },
                { id: "CYCLE_ACTIVE", label: "In Cycle" },
                { id: "SETTLED", label: "Settled" },
              ].map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setStatusFilter(st.id as any)}
                  className={`h-7 rounded-md px-2 text-[11px] font-semibold cursor-pointer ${
                    statusFilter === st.id
                      ? "bg-white text-[#286cf0] shadow-xs border border-[#e5e5e5]"
                      : "text-[#717680]"
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>

            <label className="inline-flex items-center gap-1.5 text-xs font-medium text-[#717680] cursor-pointer">
              <input
                type="checkbox"
                checked={activeOnly}
                onChange={(e) => setActiveOnly(e.target.checked)}
              />
              <span>With Balance / Orders</span>
            </label>

            <div className="relative w-56">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-[#717680]" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  subTab === "partners"
                    ? "Search partner, phone, city..."
                    : "Search captain, phone, UTR..."
                }
                className="h-8 w-full rounded-lg border border-[#d5d7da] bg-white pl-8 pr-3 text-xs text-[#171717]"
              />
            </div>
          </div>
        )}
      </div>

      {/* Partner Payables Table */}
      {subTab === "partners" && (
        <PanelCard title="Partner Store Payables (Click Any Row for Full Settlement & Order History)">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#e5e5e5] bg-[#fafafa] text-[#717680] font-semibold">
                <tr>
                  <th className="py-2.5 px-3">Partner Store</th>
                  <th className="py-2.5 px-3">Bank / UPI Account</th>
                  <th className="py-2.5 px-3 text-right">Orders · GMV</th>
                  <th className="py-2.5 px-3 text-right">Deductions</th>
                  <th className="py-2.5 px-3 text-right">Overdue / Due Today</th>
                  <th className="py-2.5 px-3 text-right">In 7d Cycle</th>
                  <th className="py-2.5 px-3 text-right">Total Payable</th>
                  <th className="py-2.5 px-3">Cycle Status</th>
                  <th className="py-2.5 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e5e5e5]/70">
                {partners.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="p-8 text-center text-[#717680]">
                      No partner payout records match the current filter.
                    </td>
                  </tr>
                ) : (
                  partners.map((p) => (
                    <tr
                      key={p.partnerId}
                      onClick={() =>
                        void navigate({
                          to: "/finance-engine/partner/$partnerId" as any,
                          params: { partnerId: p.partnerId } as any,
                        })
                      }
                      className="hover:bg-[#fafafa] cursor-pointer"
                    >
                      <td className="py-2.5 px-3">
                        <p className="font-semibold text-[#286cf0] hover:underline flex items-center gap-1">
                          <span>{p.businessName}</span>
                          <ExternalLink className="size-3 opacity-60" />
                        </p>
                        <p className="text-[11px] text-[#717680]">
                          {p.phone || p.partnerId} · {p.city} ({p.area})
                        </p>
                        <p className="text-[10px] text-[#717680]">
                          {p.gstRegistrationType}
                          {p.usesOwnRiders ? " · Own Fleet" : ""}
                        </p>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px]">
                        <div className="text-[#171717]">
                          {p.bankDetails.upiId ||
                            `${p.bankDetails.bankName} ${p.bankDetails.accountNumberMasked}`}
                        </div>
                        <div className="flex items-center gap-1.5 text-[10px] text-[#717680]">
                          {p.bankDetails.ifsc ? <span>IFSC {p.bankDetails.ifsc}</span> : null}
                          <span
                            className={
                              p.bankDetails.verified ? "text-[#05ac5f] font-semibold" : "text-amber-700"
                            }
                          >
                            {p.bankDetails.verified ? "Verified" : "Pending KYC/Bank"}
                          </span>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums">
                        <div className="font-medium text-[#171717]">{formatExactInr(p.grossRevenue)}</div>
                        <div className="text-[10px] text-[#717680]">{p.orderCount} orders</div>
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-[#717680]">
                        {formatExactInr(
                          Number(p.commissionDeducted + p.commissionGst + p.tdsDeducted + p.tcsDeducted)
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums">
                        <div className="font-semibold text-[#286cf0]">
                          Matured {formatExactInr(p.maturedPayable)}
                        </div>
                        {(p.overdueBacklog ?? 0) > 0.01 ? (
                          <div className="text-[10px] text-amber-700">
                            Overdue {formatExactInr(p.overdueBacklog)} · Today{" "}
                            {formatExactInr(p.dueStrictlyToday ?? 0)}
                          </div>
                        ) : null}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-amber-700">
                        {formatExactInr(p.accruingPayable)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-[#171717]">
                        <div>{formatExactInr(p.netPayable)}</div>
                        {p.settledAmount > 0.01 ? (
                          <div className="text-[10px] font-medium text-[#05ac5f]">
                            Paid {formatExactInr(p.settledAmount)}
                          </div>
                        ) : null}
                      </td>
                      <td className="py-2.5 px-3">
                        <CycleStatusBadge
                          status={p.status}
                          cycleDays={p.cycleDays}
                          unlockDate={p.nextUnlockDate}
                          utr={p.utr}
                        />
                      </td>
                      <td
                        className="py-2.5 px-3 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {p.netPayable > 0.01 ? (
                          <button
                            type="button"
                            disabled={!allowPay}
                            onClick={() =>
                              setDisburseTarget({
                                entityId: p.partnerId,
                                entityType: "partner",
                                name: p.businessName,
                                amount: p.maturedPayable > 0.01 ? p.maturedPayable : p.netPayable,
                                ...(p.maturedOrderIds.length ? { orderIds: p.maturedOrderIds } : {}),
                              })
                            }
                            className="rounded-lg bg-[#286cf0] hover:bg-[#1f5ad1] disabled:opacity-50 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                          >
                            {p.maturedPayable > 0.01 ? "Settle UTR" : "Advance UTR"}
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#717680]">
                            <CheckCircle2 className="size-3.5 text-[#05ac5f]" />
                            {p.status === "SETTLED" ? "Settled" : "Clear"}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </PanelCard>
      )}

      {/* Rider Payables Table */}
      {subTab === "riders" && (
        <PanelCard title="Delivery Captain Payables (Click Any Row for Trips, COD Deposits & Payouts)">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#e5e5e5] bg-[#fafafa] text-[#717680] font-semibold">
                <tr>
                  <th className="py-2.5 px-3">Delivery Captain</th>
                  <th className="py-2.5 px-3">Bank / UPI Account</th>
                  <th className="py-2.5 px-3 text-right">Trips</th>
                  <th className="py-2.5 px-3 text-right">Overdue / Due Today</th>
                  <th className="py-2.5 px-3 text-right">Today Accruing</th>
                  <th className="py-2.5 px-3 text-right">Total Payable</th>
                  <th className="py-2.5 px-3 text-right">COD Cash in Hand</th>
                  <th className="py-2.5 px-3">1d Status</th>
                  <th className="py-2.5 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e5e5e5]/70">
                {riders.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="p-8 text-center text-[#717680]">
                      No captain payout records match the current filter.
                    </td>
                  </tr>
                ) : (
                  riders.map((r) => (
                    <tr
                      key={r.riderId}
                      onClick={() =>
                        void navigate({
                          to: "/finance-engine/rider/$riderId" as any,
                          params: { riderId: r.riderId } as any,
                        })
                      }
                      className="hover:bg-[#fafafa] cursor-pointer"
                    >
                      <td className="py-2.5 px-3">
                        <p className="font-semibold text-[#286cf0] hover:underline flex items-center gap-1">
                          <span>{r.riderName}</span>
                          <ExternalLink className="size-3 opacity-60" />
                        </p>
                        <p className="text-[11px] text-[#717680]">
                          {r.phone || r.riderId} · {r.city} · {r.vehicle}
                        </p>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px]">
                        <div className="text-[#171717]">
                          {r.bankDetails.upiId ||
                            `${r.bankDetails.bankName} ${r.bankDetails.accountNumberMasked}`}
                        </div>
                        <span
                          className={
                            r.bankDetails.verified ? "text-[10px] text-[#05ac5f] font-semibold" : "text-[10px] text-amber-700"
                          }
                        >
                          {r.bankDetails.verified ? "Verified" : "Bank Pending"}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-[#717680]">
                        {r.tripCount}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums">
                        <div className="font-semibold text-[#286cf0]">
                          {formatExactInr(r.maturedPayable)}
                        </div>
                        {(r.dueStrictlyToday ?? 0) > 0.01 || (r.overdueBacklog ?? 0) > 0.01 ? (
                          <div className="text-[10px] text-[#717680]">
                            Today {formatExactInr(r.dueStrictlyToday ?? 0)} · Overdue{" "}
                            {formatExactInr(r.overdueBacklog ?? 0)}
                          </div>
                        ) : null}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-amber-700">
                        {formatExactInr(r.accruingPayable)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-[#171717]">
                        <div>{formatExactInr(r.netPayable)}</div>
                        {r.settledAmount > 0.01 ? (
                          <div className="text-[10px] font-medium text-[#05ac5f]">
                            Paid {formatExactInr(r.settledAmount)}
                          </div>
                        ) : null}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums">
                        <span
                          className={
                            r.codPendingCash > 0 ? "font-semibold text-[#eb4137]" : "text-[#05ac5f]"
                          }
                        >
                          {formatExactInr(r.codPendingCash)}
                        </span>
                      </td>
                      <td className="py-2.5 px-3">
                        <CycleStatusBadge
                          status={r.status}
                          cycleDays={r.cycleDays}
                          unlockDate={r.nextUnlockDate}
                          utr={r.utr}
                        />
                      </td>
                      <td
                        className="py-2.5 px-3 text-right whitespace-nowrap space-x-1.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {r.codPendingCash > 0 ? (
                          <button
                            type="button"
                            disabled={!allowPay}
                            onClick={() =>
                              setCodTarget({
                                riderId: r.riderId,
                                riderName: r.riderName,
                                pendingCash: r.codPendingCash,
                              })
                            }
                            className="rounded-lg border border-[#d5d7da] bg-white hover:bg-[#fafafa] disabled:opacity-50 px-2.5 py-1 text-[11px] font-semibold text-[#171717] cursor-pointer"
                          >
                            Deposit
                          </button>
                        ) : null}
                        {r.netPayable > 0.01 ? (
                          <button
                            type="button"
                            disabled={!allowPay}
                            onClick={() =>
                              setDisburseTarget({
                                entityId: r.riderId,
                                entityType: "rider",
                                name: r.riderName,
                                amount: r.maturedPayable > 0.01 ? r.maturedPayable : r.netPayable,
                                ...(r.maturedOrderIds.length ? { orderIds: r.maturedOrderIds } : {}),
                              })
                            }
                            className="rounded-lg bg-[#286cf0] hover:bg-[#1f5ad1] disabled:opacity-50 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                          >
                            Disburse UTR
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#717680]">
                            <CheckCircle2 className="size-3.5 text-[#05ac5f]" />
                            {r.status === "SETTLED" ? "Settled" : "Clear"}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </PanelCard>
      )}

      {/* Real COD Cash Vault & Captain Deposit Tracker */}
      {subTab === "cod" && (
        <div className="space-y-4">
          <PanelCard title="Captain COD Custody Summary & Deposit Controls">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#e5e5e5] bg-[#fafafa] text-[#717680] font-semibold">
                  <tr>
                    <th className="py-2.5 px-3">Delivery Captain</th>
                    <th className="py-2.5 px-3 text-right">COD Orders</th>
                    <th className="py-2.5 px-3 text-right">Collected Cash</th>
                    <th className="py-2.5 px-3 text-right">Deposited</th>
                    <th className="py-2.5 px-3 text-right">Pending Cash in Hand</th>
                    <th className="py-2.5 px-3">Last Deposit Ref</th>
                    <th className="py-2.5 px-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e5e5e5]/70">
                  {riderCodSummary.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-8 text-center text-[#717680]">
                        No COD cash custody records in selected range.
                      </td>
                    </tr>
                  ) : (
                    riderCodSummary.map((rc) => (
                      <tr
                        key={rc.riderKey}
                        onClick={() =>
                          void navigate({
                            to: "/finance-engine/rider/$riderId" as any,
                            params: { riderId: rc.riderId } as any,
                          })
                        }
                        className="hover:bg-[#fafafa] cursor-pointer"
                      >
                        <td className="py-2.5 px-3">
                          <span className="font-semibold text-[#286cf0] hover:underline">
                            {rc.riderName}
                          </span>
                          <div className="text-[11px] text-[#717680]">
                            {rc.phone || rc.riderId} · {rc.city}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-[#717680]">
                          {rc.ordersCount}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums font-medium text-[#171717]">
                          {formatExactInr(rc.collected)}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-[#05ac5f] font-semibold">
                          {formatExactInr(rc.deposited)}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-[#eb4137]">
                          {formatExactInr(rc.pendingCashInHand)}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[11px] text-[#717680]">
                          {rc.lastDepositRef
                            ? `${rc.lastDepositAt} · ${rc.lastDepositMode} (${rc.lastDepositRef})`
                            : "No deposits yet"}
                        </td>
                        <td
                          className="py-2.5 px-3 text-right"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            disabled={!allowPay || rc.pendingCashInHand <= 0}
                            onClick={() =>
                              setCodTarget({
                                riderId: rc.riderId,
                                riderName: rc.riderName,
                                pendingCash: rc.pendingCashInHand,
                              })
                            }
                            className="rounded-lg bg-[#05ac5f] hover:bg-[#048a4c] disabled:opacity-45 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                          >
                            Record Deposit
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </PanelCard>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <PanelCard title={`Verified Captain Deposit Log (${codDeposits.length})`}>
              <div className="overflow-x-auto max-h-72 overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#e5e5e5] bg-[#fafafa] text-[#717680] font-semibold sticky top-0">
                    <tr>
                      <th className="py-2 px-3">Date</th>
                      <th className="py-2 px-3">Captain</th>
                      <th className="py-2 px-3">Mode / Ref</th>
                      <th className="py-2 px-3 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#e5e5e5]/70">
                    {codDeposits.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="p-6 text-center text-[#717680]">
                          No verified captain cash/UPI deposits yet.
                        </td>
                      </tr>
                    ) : (
                      codDeposits.map((dp) => (
                        <tr key={dp.id} className="hover:bg-[#fafafa]">
                          <td className="py-2 px-3 font-mono text-[#717680]">{dp.ymd}</td>
                          <td className="py-2 px-3 font-medium text-[#171717]">{dp.riderName}</td>
                          <td className="py-2 px-3 font-mono text-[11px] text-[#717680]">
                            {dp.mode} · {dp.reference}
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums font-semibold text-[#05ac5f]">
                            {formatExactInr(dp.amount)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </PanelCard>

            <PanelCard title={`Realized COD Order Collections (${codVault.length})`}>
              <div className="overflow-x-auto max-h-72 overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#e5e5e5] bg-[#fafafa] text-[#717680] font-semibold sticky top-0">
                    <tr>
                      <th className="py-2 px-3">Date</th>
                      <th className="py-2 px-3">Order</th>
                      <th className="py-2 px-3">Captain</th>
                      <th className="py-2 px-3 text-right">Collected</th>
                      <th className="py-2 px-3 text-right">Pending</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#e5e5e5]/70">
                    {codVault.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="p-6 text-center text-[#717680]">
                          No COD cash collections in timeframe.
                        </td>
                      </tr>
                    ) : (
                      codVault.map((c) => (
                        <tr key={c.id} className="hover:bg-[#fafafa]">
                          <td className="py-2 px-3 font-mono text-[#717680]">{c.ymd}</td>
                          <td className="py-2 px-3 font-mono font-semibold text-[#286cf0]">
                            {c.orderCode || c.orderId}
                          </td>
                          <td className="py-2 px-3 text-[#171717]">{c.riderName}</td>
                          <td className="py-2 px-3 text-right tabular-nums text-[#171717]">
                            {formatExactInr(c.collected)}
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums font-semibold text-[#eb4137]">
                            {formatExactInr(c.pending)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </PanelCard>
          </div>
        </div>
      )}

      {/* Bank Accounts Panel */}
      {subTab === "banks" && (
        <PanelCard
          title="Corporate Bank Accounts"
          actions={
            <button
              type="button"
              disabled={!allowPay}
              onClick={() => {
                if (!allowPay) {
                  toast.error("Requires finance-engine:payment permission");
                  return;
                }
                setShowAddBank((v) => !v);
              }}
              className="inline-flex items-center gap-1.5 h-8 rounded-lg bg-[#171717] disabled:opacity-50 px-3 text-xs font-semibold text-white cursor-pointer"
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
                        onClick={() => deleteBankMutation.mutate(acc.id)}
                        className="p-1.5 rounded-lg border border-[#d5d7da] text-[#717680] hover:text-[#eb4137] disabled:opacity-50 cursor-pointer"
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

      <DisburseUtrModal
        key={disburseTarget ? `${disburseTarget.entityId}-${disburseTarget.amount}` : "none"}
        target={disburseTarget}
        onClose={() => setDisburseTarget(null)}
      />
      <RecordCodDepositModal
        key={codTarget ? `${codTarget.riderId}-${codTarget.pendingCash}` : "cod-none"}
        target={codTarget}
        onClose={() => setCodTarget(null)}
      />
    </div>
  );
}

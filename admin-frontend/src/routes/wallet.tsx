import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Banknote,
  BarChart3,
  Bike,
  Check,
  CheckCircle2,
  CreditCard,
  Download,
  FileText,
  History,
  Landmark,
  Lock,
  PlusCircle,
  RefreshCw,
  RotateCcw,
  Scale,
  Search,
  ShieldCheck,
  Sliders,
  Store,
  TrendingUp,
  Unlock,
  User,
  Wallet,
  X,
} from "lucide-react";
import { toast } from "sonner";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/ui/select";
import { AdminShell } from "../components/AdminShell";
import { DataTable, StatusPill } from "../components/AdminUI";
import { AdaptiveDistributionChart, RevenueAreaChart } from "../components/AdminCharts";
import {
  PageHeaderBar,
  PanelCard,
  ScopedFilterBar,
  TappableKpiTile,
} from "../components/layout/PagePrimitives";
import {
  AdjustBalanceDialog,
  BlockWalletDialog,
  GlobalAdjustWalletDialog,
  IssueRefundDialog,
  RejectRefundDialog,
  UserWalletStatementDialog,
} from "../components/wallet/WalletDialogs";
import { AnimatedCounter } from "@/components/ui/AnimatedCounter";
import { exportCsvData } from "../lib/crm-pdf-export";
import { adminHead } from "../lib/head";
import { useStaffPermissions } from "../lib/rbac";
import { requireAdminSession } from "../lib/require-admin-session";
import {
  approveAdminRefund,
  approveSettlementRecord,
  approveWithdrawal,
  batchDisburseSettlements,
  fetchAdminRefunds,
  fetchAdminRefundsStats,
  fetchAllWallets,
  fetchFinanceKpis,
  fetchRevenueSplit,
  fetchSettlementsOverview,
  fetchTransactions,
  fetchWithdrawRequests,
  rejectAdminRefund,
  rejectWithdrawal,
  type AccountWallet,
} from "../api/wallet";

export const Route = createFileRoute("/wallet")({
  beforeLoad: requireAdminSession,
  head: () =>
    adminHead("Wallet, Payouts & Settlements", "Escrow balances, settlements, refunds and payout approvals."),
  component: WalletPage,
});

export function WalletPage() {
  const queryClient = useQueryClient();
  const { allCities, allowedCities, canRead, canPay } = useStaffPermissions();
  const allowRead = canRead("wallet");
  const allowPay = canPay("wallet") || canPay("finance-engine");

  const walletsQuery = useQuery({ queryKey: ["admin", "finance", "all-wallets"], queryFn: fetchAllWallets, enabled: allowRead });
  const splitQuery = useQuery({ queryKey: ["admin", "finance", "split"], queryFn: fetchRevenueSplit, enabled: allowRead });
  const withdrawalsQuery = useQuery({ queryKey: ["admin", "finance", "withdrawals"], queryFn: fetchWithdrawRequests, enabled: allowRead });
  const transactionsQuery = useQuery({ queryKey: ["admin", "finance", "transactions"], queryFn: fetchTransactions, enabled: allowRead });
  const refundsQuery = useQuery({ queryKey: ["admin", "finance", "refunds"], queryFn: fetchAdminRefunds, enabled: allowRead });
  const refundStatsQuery = useQuery({ queryKey: ["admin", "finance", "refund-stats"], queryFn: fetchAdminRefundsStats, enabled: allowRead });
  const settlementsQuery = useQuery({ queryKey: ["admin", "finance", "settlements-overview"], queryFn: fetchSettlementsOverview, enabled: allowRead });
  useQuery({ queryKey: ["admin", "finance", "kpis"], queryFn: fetchFinanceKpis, enabled: allowRead });

  const [activeTab, setActiveTab] = useState<
    "wallets" | "settlements" | "refunds" | "withdrawals" | "split" | "ledger" | "cod"
  >("wallets");
  const [roleFilter, setRoleFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "blocked">("all");
  const [cityFilter, setCityFilter] = useState("all");
  const [dateFilter, setDateFilter] = useState<"all" | "today" | "yesterday" | "7d" | "30d" | "this_month">("all");
  const [sortBy, setSortBy] = useState<"balance_desc" | "balance_asc" | "earned_desc" | "spent_desc" | "name_asc">("balance_desc");
  const [settlementRoleFilter, setSettlementRoleFilter] = useState<"all" | "partner" | "rider">("all");
  const [settlementStatusFilter, setSettlementStatusFilter] = useState<"all" | "settled" | "pending">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [adjustTarget, setAdjustTarget] = useState<AccountWallet | null>(null);
  const [statementTarget, setStatementTarget] = useState<AccountWallet | null>(null);
  const [blockTarget, setBlockTarget] = useState<AccountWallet | null>(null);
  const [rejectTarget, setRejectTarget] = useState<{ id: string; refundNumber: string; amount: number } | null>(null);
  const [globalAdjustOpen, setGlobalAdjustOpen] = useState(false);

  const allowedCitySet = useMemo(
    () => new Set(allowedCities.map((c) => c.trim().toLowerCase())),
    [allowedCities]
  );

  const allWallets = useMemo(() => {
    const raw = walletsQuery.data ?? [];
    if (allCities || allowedCitySet.size === 0) return raw;
    return raw.filter((w) => !w.city || allowedCitySet.has(w.city.trim().toLowerCase()));
  }, [walletsQuery.data, allCities, allowedCitySet]);

  const allWithdrawals = withdrawalsQuery.data ?? [];
  const allTxns = transactionsQuery.data ?? [];
  const allRefunds = refundsQuery.data ?? [];
  const settlementsOverview = settlementsQuery.data;

  const approveRefundMutation = useMutation({
    mutationFn: (refundId: string) => approveAdminRefund(refundId),
    onSuccess: () => {
      toast.success("Refund approved and executed.");
      queryClient.invalidateQueries({ queryKey: ["admin", "finance", "refunds"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "finance", "refund-stats"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "finance", "all-wallets"] });
    },
    onError: (err: any) => toast.error(err?.message || "Failed to approve refund."),
  });

  const rejectRefundMutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) => rejectAdminRefund(id, reason),
    onSuccess: () => {
      toast.success("Refund claim rejected.");
      setRejectTarget(null);
      queryClient.invalidateQueries({ queryKey: ["admin", "finance", "refunds"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "finance", "refund-stats"] });
    },
    onError: (err: any) => toast.error(err?.message || "Failed to reject refund."),
  });

  const decideWithdrawalMutation = useMutation({
    mutationFn: ({ id, action }: { id: string; action: "approve" | "reject" }) =>
      action === "approve" ? approveWithdrawal(id) : rejectWithdrawal(id),
    onSuccess: (_d, vars) => {
      toast.success(`Withdrawal ${vars.action}d.`);
      queryClient.invalidateQueries({ queryKey: ["admin", "finance", "withdrawals"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "finance", "kpis"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "finance", "all-wallets"] });
      queryClient.invalidateQueries({ queryKey: ["finance-v2"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "dashboard"] });
    },
    onError: (err: any) => toast.error(err?.message || "Failed to update withdrawal."),
  });

  const batchDisburseMutation = useMutation({
    mutationFn: () => batchDisburseSettlements(),
    onSuccess: (res) => {
      toast.success(`Disbursed ${res.disbursedCount} payouts (₹${res.totalAmount}).`);
      queryClient.invalidateQueries({ queryKey: ["admin", "finance", "settlements-overview"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "finance", "withdrawals"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "finance", "kpis"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "finance", "all-wallets"] });
      queryClient.invalidateQueries({ queryKey: ["finance-v2"] });
    },
    onError: (err: any) => toast.error(err?.message || "Failed to execute batch settlement."),
  });

  const approveSettlementMutation = useMutation({
    mutationFn: (settlementId: string) => approveSettlementRecord(settlementId),
    onSuccess: () => {
      toast.success("Settlement marked completed.");
      queryClient.invalidateQueries({ queryKey: ["admin", "finance", "settlements-overview"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "finance", "withdrawals"] });
      queryClient.invalidateQueries({ queryKey: ["finance-v2"] });
    },
    onError: (err: any) => toast.error(err?.message || "Failed to approve settlement."),
  });

  const availableCities = useMemo(() => {
    const set = new Set<string>();
    allWallets.forEach((w) => {
      if (w.city && w.city.trim()) set.add(w.city.trim());
    });
    return Array.from(set).sort();
  }, [allWallets]);

  const matchesDateFilter = (isoStr?: string, filter: string = "all") => {
    if (filter === "all" || !isoStr) return true;
    const d = new Date(isoStr);
    const now = new Date();
    if (isNaN(d.getTime())) return true;
    if (filter === "today") return d.toDateString() === now.toDateString();
    if (filter === "yesterday") {
      const y = new Date(now);
      y.setDate(y.getDate() - 1);
      return d.toDateString() === y.toDateString();
    }
    if (filter === "7d") return now.getTime() - d.getTime() <= 7 * 86400000;
    if (filter === "30d") return now.getTime() - d.getTime() <= 30 * 86400000;
    if (filter === "this_month") return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
    return true;
  };

  const filteredWallets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const result = allWallets.filter((w) => {
      const matchSearch =
        !q || [w.name, w.phone, w.city, w.role, w.id, w.status].filter(Boolean).join(" ").toLowerCase().includes(q);
      const matchRole = roleFilter === "all" || w.role.toLowerCase() === roleFilter.toLowerCase();
      const isBlocked = w.status === "Blocked" || (w as any).isBlocked === true;
      const matchStatus = statusFilter === "all" || (statusFilter === "blocked" ? isBlocked : !isBlocked);
      const matchCity = cityFilter === "all" || (w.city && w.city.toLowerCase() === cityFilter.toLowerCase());
      const matchDate = matchesDateFilter(w.updatedAt || w.createdAt, dateFilter);
      return matchSearch && matchRole && matchStatus && matchCity && matchDate;
    });

    return [...result].sort((a, b) => {
      if (sortBy === "balance_desc") return b.balance - a.balance;
      if (sortBy === "balance_asc") return a.balance - b.balance;
      if (sortBy === "earned_desc") return b.totalEarned - a.totalEarned;
      if (sortBy === "spent_desc") return (b.totalSpent ?? 0) - (a.totalSpent ?? 0);
      return a.name.localeCompare(b.name);
    });
  }, [allWallets, searchQuery, roleFilter, statusFilter, cityFilter, dateFilter, sortBy]);

  const walletSummary = useMemo(() => {
    let totalBalance = 0;
    let customerBalance = 0;
    let partnerBalance = 0;
    let riderBalance = 0;
    let codFloat = 0;
    let blockedCount = 0;
    let totalRiderCodCash = 0;
    let activeRidersCount = 0;

    allWallets.forEach((w) => {
      totalBalance += w.balance || 0;
      if (w.role === "customer") customerBalance += w.balance || 0;
      if (w.role === "partner") partnerBalance += w.balance || 0;
      if (w.role === "rider") {
        activeRidersCount += 1;
        riderBalance += w.balance || 0;
        if (w.codCashInHand) codFloat += w.codCashInHand;
        totalRiderCodCash += Number((w as any).codCash) || 0;
      }
      if (w.status === "Blocked" || (w as any).isBlocked) blockedCount += 1;
    });

    const filteredTotal = filteredWallets.reduce((sum, w) => sum + (w.balance || 0), 0);
    return { totalBalance, customerBalance, partnerBalance, riderBalance, codFloat, blockedCount, filteredTotal, totalRiderCodCash, activeRidersCount };
  }, [allWallets, filteredWallets]);

  const escrowSplitData = useMemo(
    () => [
      { label: "Customer Float", value: walletSummary.customerBalance },
      { label: "Partner Balances", value: walletSummary.partnerBalance },
      { label: "Captain Balances", value: walletSummary.riderBalance },
    ],
    [walletSummary]
  );

  const filteredRefunds = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allRefunds.filter((r) => !q || [r.refundNumber, r.orderNumber, r.customerName, r.customerPhone, r.reason, r.status].join(" ").toLowerCase().includes(q));
  }, [allRefunds, searchQuery]);

  const filteredSettlements = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return (settlementsOverview?.settlements || []).filter((s) => {
      const matchSearch = !q || [s.accountName, s.orderCode, s.utr, s.role, s.id].join(" ").toLowerCase().includes(q);
      const matchRole = settlementRoleFilter === "all" || s.role.toLowerCase() === settlementRoleFilter.toLowerCase();
      const matchStatus = settlementStatusFilter === "all" || s.status.toLowerCase() === settlementStatusFilter.toLowerCase();
      return matchSearch && matchRole && matchStatus;
    });
  }, [settlementsOverview, searchQuery, settlementRoleFilter, settlementStatusFilter]);

  const isWalletFiltered =
    searchQuery.trim() !== "" || roleFilter !== "all" || statusFilter !== "all" || cityFilter !== "all" || dateFilter !== "all" || sortBy !== "balance_desc";

  const resetWalletFilters = () => {
    setSearchQuery("");
    setRoleFilter("all");
    setStatusFilter("all");
    setCityFilter("all");
    setDateFilter("all");
    setSortBy("balance_desc");
  };

  const handleExportWalletsCsv = () => {
    exportCsvData(
      `quickpress_wallets_${new Date().toISOString().slice(0, 10)}.csv`,
      filteredWallets.map((w) => ({
        AccountId: w.id,
        Name: w.name,
        Role: w.role,
        Phone: w.phone,
        City: w.city || "",
        BalanceINR: w.balance.toFixed(2),
        TotalEarnedINR: w.totalEarned.toFixed(2),
        TotalSpentINR: (w.totalSpent ?? 0).toFixed(2),
        CodFloatINR: (w.codCashInHand ?? 0).toFixed(2),
        Status: w.status,
      }))
    );
    toast.success("Wallets CSV downloaded.");
  };

  return (
    <AdminShell title="Wallet & Payouts">
      <div className="space-y-4 pb-16">
        <PageHeaderBar
          eyebrow="TREASURY & ESCROW CLEARING HOUSE"
          title="Wallet, Payouts & Settlement Center"
          dateLabel={`${allWallets.length} wallets · ${allWithdrawals.filter((w) => w.status === "Pending").length} pending payouts · ${allRefunds.filter((r) => r.status === "Pending").length} open refunds`}
          actions={
            <>
              <button
                type="button"
                onClick={() => {
                  walletsQuery.refetch();
                  refundsQuery.refetch();
                  refundStatsQuery.refetch();
                  withdrawalsQuery.refetch();
                  transactionsQuery.refetch();
                  settlementsQuery.refetch();
                }}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
              >
                <RefreshCw className={`size-3.5 ${walletsQuery.isRefetching ? "animate-spin text-[#286cf0]" : "text-[#717680]"}`} />
                <span>Refresh</span>
              </button>
              <button
                type="button"
                onClick={handleExportWalletsCsv}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
              >
                <Download className="size-3.5 text-[#05ac5f]" />
                <span>Export CSV</span>
              </button>
              {allowPay && (
                <>
                  <button
                    type="button"
                    onClick={() => setGlobalAdjustOpen(true)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#286cf0] px-3 text-xs font-medium text-white hover:bg-[#1e5cd4] cursor-pointer"
                  >
                    <PlusCircle className="size-3.5" />
                    <span>Recharge / Deduct</span>
                  </button>
                  <IssueRefundDialog disabled={!allowPay} />
                </>
              )}
            </>
          }
        />

        {/* 6 Tappable Eyris KPI Tiles */}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <TappableKpiTile
            label="Platform Escrow Pool"
            value={<AnimatedCounter value={walletSummary.totalBalance} format="inr" decimals={2} />}
            subtext={`${allWallets.length} registered wallets`}
            icon={<Wallet className="size-4 text-[#286cf0]" />}
            tone="primary"
            active={activeTab === "wallets" && roleFilter === "all"}
            onClick={() => {
              setActiveTab("wallets");
              setRoleFilter("all");
              setStatusFilter("all");
            }}
          />
          <TappableKpiTile
            label="Customer Float Pool"
            value={<AnimatedCounter value={walletSummary.customerBalance} format="inr" decimals={2} />}
            subtext={`${allWallets.filter((w) => w.role === "customer").length} Customers`}
            icon={<User className="size-4 text-[#286cf0]" />}
            active={activeTab === "wallets" && roleFilter === "customer"}
            onClick={() => {
              setActiveTab("wallets");
              setRoleFilter("customer");
            }}
          />
          <TappableKpiTile
            label="Partner Store Escrow"
            value={<AnimatedCounter value={walletSummary.partnerBalance} format="inr" decimals={2} />}
            subtext={`${allWallets.filter((w) => w.role === "partner").length} Stores`}
            icon={<Store className="size-4 text-[#05ac5f]" />}
            active={activeTab === "wallets" && roleFilter === "partner"}
            onClick={() => {
              setActiveTab("wallets");
              setRoleFilter("partner");
            }}
          />
          <TappableKpiTile
            label="Captain Fleet Escrow"
            value={<AnimatedCounter value={walletSummary.riderBalance} format="inr" decimals={2} />}
            subtext={`${allWallets.filter((w) => w.role === "rider").length} Captains`}
            icon={<Bike className="size-4 text-[#286cf0]" />}
            active={activeTab === "wallets" && roleFilter === "rider"}
            onClick={() => {
              setActiveTab("wallets");
              setRoleFilter("rider");
            }}
          />
          <TappableKpiTile
            label="Fleet COD Float"
            value={<AnimatedCounter value={walletSummary.codFloat} format="inr" decimals={2} />}
            subtext={walletSummary.codFloat > 0 ? "Cash pending deposit" : "All cleared"}
            icon={<Banknote className="size-4 text-[#f59e0b]" />}
            tone={walletSummary.codFloat > 0 ? "warning" : "default"}
            active={activeTab === "cod"}
            onClick={() => setActiveTab("cod")}
          />
          <TappableKpiTile
            label="Frozen Wallets"
            value={<AnimatedCounter value={walletSummary.blockedCount} format="number" />}
            subtext={walletSummary.blockedCount > 0 ? "Security freeze active" : "Zero frozen"}
            icon={<Lock className="size-4 text-[#eb4137]" />}
            tone={walletSummary.blockedCount > 0 ? "danger" : "default"}
            active={activeTab === "wallets" && statusFilter === "blocked"}
            onClick={() => {
              setActiveTab("wallets");
              setStatusFilter("blocked");
            }}
          />
        </div>

        {/* Clean Navigation Pill Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#e5e5e5] bg-white p-1.5">
          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                { id: "wallets", label: `All Accounts (${allWallets.length})`, icon: CreditCard },
                { id: "settlements", label: `Settlements (${settlementsOverview?.settlements?.length ?? 0})`, icon: Scale },
                { id: "refunds", label: `Refunds (${allRefunds.length})`, icon: RotateCcw },
                { id: "withdrawals", label: `Payouts (${allWithdrawals.length})`, icon: Landmark },
                { id: "split", label: "3-Way Split", icon: BarChart3 },
                { id: "ledger", label: `Ledger (${allTxns.length})`, icon: FileText },
                { id: "cod", label: "Fleet COD", icon: Bike },
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                    activeTab === t.id
                      ? "bg-[#eff4ff] text-[#286cf0] font-semibold"
                      : "text-[#717680] hover:text-[#171717] hover:bg-[#fafafa]"
                  }`}
                >
                  <Icon className="size-3.5" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>
          <span className="inline-flex items-center gap-1.5 px-2.5 text-[11px] font-medium text-[#027a48]">
            <ShieldCheck className="size-3.5" /> Double-Entry Balanced
          </span>
        </div>

        {/* TAB 1: WALLETS DIRECTORY */}
        {activeTab === "wallets" && (
          <div className="space-y-4">
            <ScopedFilterBar singleLine showReset={isWalletFiltered} onReset={resetWalletFilters}>
              <div className="relative min-w-[200px]">
                <Search className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-[#717680]" />
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search name, phone, city..."
                  className="h-8 w-full rounded-md border border-[#d5d7da] bg-white pl-8 pr-3 text-xs text-[#171717] placeholder:text-[#717680] focus:border-[#286cf0] focus:outline-none"
                />
              </div>

              <Select value={roleFilter} onValueChange={setRoleFilter}>
                <SelectTrigger className="h-8 w-36 rounded-md bg-white text-xs border-[#d5d7da] shrink-0">
                  <SelectValue placeholder="All Roles" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Roles ({allWallets.length})</SelectItem>
                  <SelectItem value="customer">Customers</SelectItem>
                  <SelectItem value="partner">Partner Stores</SelectItem>
                  <SelectItem value="rider">Captains</SelectItem>
                </SelectContent>
              </Select>

              <Select value={statusFilter} onValueChange={(v: any) => setStatusFilter(v)}>
                <SelectTrigger className="h-8 w-32 rounded-md bg-white text-xs border-[#d5d7da] shrink-0">
                  <SelectValue placeholder="Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Status</SelectItem>
                  <SelectItem value="active">Active</SelectItem>
                  <SelectItem value="blocked">Frozen</SelectItem>
                </SelectContent>
              </Select>

              <Select value={cityFilter} onValueChange={setCityFilter}>
                <SelectTrigger className="h-8 w-36 rounded-md bg-white text-xs border-[#d5d7da] shrink-0">
                  <SelectValue placeholder="City" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Cities</SelectItem>
                  {availableCities.map((c) => (
                    <SelectItem key={c} value={c}>{c}</SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select value={dateFilter} onValueChange={(v: any) => setDateFilter(v)}>
                <SelectTrigger className="h-8 w-32 rounded-md bg-white text-xs border-[#d5d7da] shrink-0">
                  <SelectValue placeholder="Date" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Time</SelectItem>
                  <SelectItem value="today">Today</SelectItem>
                  <SelectItem value="yesterday">Yesterday</SelectItem>
                  <SelectItem value="7d">Last 7D</SelectItem>
                  <SelectItem value="30d">Last 30D</SelectItem>
                  <SelectItem value="this_month">This Month</SelectItem>
                </SelectContent>
              </Select>

              <Select value={sortBy} onValueChange={(v: any) => setSortBy(v)}>
                <SelectTrigger className="h-8 w-40 rounded-md bg-white text-xs border-[#d5d7da] shrink-0 ml-auto">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="balance_desc">Balance High-Low</SelectItem>
                  <SelectItem value="balance_asc">Balance Low-High</SelectItem>
                  <SelectItem value="earned_desc">Earned High-Low</SelectItem>
                  <SelectItem value="spent_desc">Spent High-Low</SelectItem>
                  <SelectItem value="name_asc">Name A-Z</SelectItem>
                </SelectContent>
              </Select>
            </ScopedFilterBar>

            <PanelCard
              title={`Accounts Directory (${filteredWallets.length})`}
              icon={<CreditCard className="size-4 text-[#286cf0]" />}
              actions={
                <span className="text-xs font-medium text-[#717680] tabular-nums">
                  Pool: <strong className="text-[#171717]">₹{walletSummary.filteredTotal.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</strong>
                </span>
              }
            >
              <DataTable
                loading={walletsQuery.isLoading}
                rows={filteredWallets}
                emptyMessage="No wallets match current filters."
                columns={[
                  {
                    key: "name",
                    label: "Account",
                    render: (w) => (
                      <div className="flex items-center gap-2.5">
                        <div className="flex size-8 shrink-0 items-center justify-center rounded-md bg-[#eff4ff] text-[#286cf0]">
                          {w.role === "customer" ? <User className="size-4" /> : w.role === "partner" ? <Store className="size-4" /> : <Bike className="size-4" />}
                        </div>
                        <div className="min-w-0">
                          <p className="font-semibold text-[#171717] text-xs truncate">{w.name}</p>
                          <p className="text-[11px] text-[#717680] font-mono">
                            {w.phone} · <span className="font-sans">{w.city || "Default Hub"}</span>
                          </p>
                        </div>
                      </div>
                    ),
                  },
                  {
                    key: "role",
                    label: "Role",
                    render: (w) => (
                      <span className="inline-block rounded bg-[#fafafa] border border-[#e5e5e5] px-2 py-0.5 text-[10px] font-semibold uppercase text-[#171717]">
                        {w.role}
                      </span>
                    ),
                  },
                  {
                    key: "balance",
                    label: "Balance",
                    render: (w) => (
                      <span className="font-semibold text-xs text-[#171717] tabular-nums">
                        ₹{w.balance.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                      </span>
                    ),
                  },
                  {
                    key: "totalEarned",
                    label: "Inflow / Outflow",
                    render: (w) => (
                      <div className="text-xs tabular-nums">
                        <span className="font-medium text-[#05ac5f] block">+₹{w.totalEarned.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</span>
                        <span className="text-[11px] text-[#717680]">-₹{(w.totalSpent ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</span>
                      </div>
                    ),
                  },
                  {
                    key: "cod",
                    label: "COD Float",
                    render: (w) =>
                      w.role === "rider" && (w.codCashInHand ?? 0) > 0 ? (
                        <span className="inline-flex items-center gap-1 rounded bg-[#fffaeb] border border-[#fedf89] px-2 py-0.5 text-[11px] font-semibold text-[#b54708] tabular-nums">
                          ₹{(w.codCashInHand ?? 0).toFixed(2)}
                        </span>
                      ) : (
                        <span className="text-xs text-[#717680]">—</span>
                      ),
                  },
                  {
                    key: "status",
                    label: "Status",
                    render: (w) => {
                      const isBlocked = w.status === "Blocked" || (w as any).isBlocked;
                      return isBlocked ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#fef3f2] px-2 py-0.5 text-[10px] font-semibold text-[#b42318] border border-[#fecdca]">
                          <Lock className="size-2.5" /> Frozen
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#ecfdf3] px-2 py-0.5 text-[10px] font-semibold text-[#027a48] border border-[#abefc6]">
                          Active
                        </span>
                      );
                    },
                  },
                  {
                    key: "actions",
                    label: "Actions",
                    render: (w) => {
                      const isBlocked = w.status === "Blocked" || (w as any).isBlocked;
                      return (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={!allowPay}
                            onClick={() => setAdjustTarget(w)}
                            className="inline-flex h-7 items-center gap-1 rounded border border-[#d5d7da] bg-white px-2 text-[11px] font-medium text-[#171717] hover:bg-[#fafafa] disabled:opacity-40 cursor-pointer"
                          >
                            <Sliders className="size-3 text-[#286cf0]" />
                            <span>Adjust</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setStatementTarget(w)}
                            className="inline-flex h-7 items-center gap-1 rounded border border-[#d5d7da] bg-white px-2 text-[11px] font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
                          >
                            <History className="size-3 text-[#717680]" />
                            <span>Ledger</span>
                          </button>
                          <button
                            type="button"
                            disabled={!allowPay}
                            onClick={() => setBlockTarget(w)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#d5d7da] bg-white text-[#171717] hover:bg-[#fafafa] disabled:opacity-40 cursor-pointer"
                            title={isBlocked ? "Unfreeze" : "Freeze"}
                          >
                            {isBlocked ? <Unlock className="size-3 text-[#f59e0b]" /> : <Lock className="size-3 text-[#eb4137]" />}
                          </button>
                        </div>
                      );
                    },
                  },
                ]}
              />
            </PanelCard>
          </div>
        )}

        {/* TAB 2: SETTLEMENTS */}
        {activeTab === "settlements" && (
          <PanelCard
            title="Auto Settlement & Margin Clearing"
            icon={<Scale className="size-4 text-[#286cf0]" />}
            actions={
              allowPay ? (
                <button
                  type="button"
                  disabled={batchDisburseMutation.isPending}
                  onClick={() => batchDisburseMutation.mutate()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#05ac5f] px-3 text-xs font-medium text-white hover:bg-[#048a4c] disabled:opacity-50 cursor-pointer"
                >
                  <Banknote className={`size-3.5 ${batchDisburseMutation.isPending ? "animate-spin" : ""}`} />
                  <span>{batchDisburseMutation.isPending ? "Disbursing..." : "Batch Settle Pending"}</span>
                </button>
              ) : null
            }
          >
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="p-3.5 rounded-lg border border-[#e5e5e5] bg-[#fafafa]">
                  <span className="text-[11px] font-medium text-[#717680] block">Partner Settled</span>
                  <span className="text-lg font-semibold text-[#171717] tabular-nums">
                    ₹{(settlementsOverview?.summary.totalPartnerSettled || 0).toLocaleString("en-IN")}
                  </span>
                </div>
                <div className="p-3.5 rounded-lg border border-[#e5e5e5] bg-[#fafafa]">
                  <span className="text-[11px] font-medium text-[#717680] block">Captain Settled</span>
                  <span className="text-lg font-semibold text-[#171717] tabular-nums">
                    ₹{(settlementsOverview?.summary.totalRiderSettled || 0).toLocaleString("en-IN")}
                  </span>
                </div>
                <div className="p-3.5 rounded-lg border border-[#e5e5e5] bg-[#fafafa]">
                  <span className="text-[11px] font-medium text-[#717680] block">Platform Commission</span>
                  <span className="text-lg font-semibold text-[#286cf0] tabular-nums">
                    ₹{(settlementsOverview?.summary.totalPlatformCommission || 0).toLocaleString("en-IN")}
                  </span>
                </div>
                <div className="p-3.5 rounded-lg border border-[#e5e5e5] bg-[#fafafa]">
                  <span className="text-[11px] font-medium text-[#717680] block">Platform Net Margin</span>
                  <span className="text-lg font-semibold text-[#05ac5f] tabular-nums">
                    ₹{(settlementsOverview?.summary.totalPlatformNetMargin || 0).toLocaleString("en-IN")}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative min-w-[220px] flex-1 max-w-sm">
                  <Search className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-[#717680]" />
                  <input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search order, partner, captain, UTR..."
                    className="h-8 w-full rounded-md border border-[#d5d7da] bg-white pl-8 pr-3 text-xs text-[#171717]"
                  />
                </div>
                <Select value={settlementRoleFilter} onValueChange={(v: any) => setSettlementRoleFilter(v)}>
                  <SelectTrigger className="h-8 w-36 rounded-md bg-white text-xs border-[#d5d7da]"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Accounts</SelectItem>
                    <SelectItem value="partner">Partner Stores</SelectItem>
                    <SelectItem value="rider">Captains</SelectItem>
                  </SelectContent>
                </Select>
                <Select value={settlementStatusFilter} onValueChange={(v: any) => setSettlementStatusFilter(v)}>
                  <SelectTrigger className="h-8 w-32 rounded-md bg-white text-xs border-[#d5d7da]"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Status</SelectItem>
                    <SelectItem value="settled">Settled</SelectItem>
                    <SelectItem value="pending">Pending</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <DataTable
                headers={["Account", "Type", "Order", "Gross", "Fee", "Net Payout", "Status", "UTR", "Date", "Action"]}
                rows={filteredSettlements.map((s) => [
                  <div key="acc">
                    <div className="font-semibold text-xs text-[#171717]">{s.accountName}</div>
                    <div className="text-[10px] font-mono text-[#717680]">{s.id.slice(0, 14)}</div>
                  </div>,
                  <span key="role" className="text-[11px] font-medium uppercase text-[#717680]">{s.role}</span>,
                  <span key="ord" className="font-mono text-xs font-semibold text-[#171717]">{s.orderCode}</span>,
                  <span key="gross" className="text-xs tabular-nums">₹{s.grossAmount.toFixed(2)}</span>,
                  <span key="comm" className="text-xs text-[#eb4137] tabular-nums">-₹{s.commission.toFixed(2)}</span>,
                  <span key="net" className="font-mono text-xs font-semibold text-[#05ac5f] tabular-nums">₹{s.netPayout.toFixed(2)}</span>,
                  <StatusPill key="status" status={s.status.toLowerCase() === "settled" ? "completed" : "pending"} value={s.status} />,
                  <span key="utr" className="font-mono text-[11px] text-[#717680]">{s.utr}</span>,
                  <span key="date" className="text-[11px] text-[#717680]">{s.date}</span>,
                  <div key="act">
                    {s.status.toLowerCase() === "pending" ? (
                      <button
                        type="button"
                        disabled={!allowPay || approveSettlementMutation.isPending}
                        onClick={() => approveSettlementMutation.mutate(s.id)}
                        className="inline-flex h-7 items-center rounded border border-[#abefc6] bg-[#ecfdf3] px-2 text-[11px] font-medium text-[#027a48] hover:bg-[#d1fadf] disabled:opacity-40 cursor-pointer"
                      >
                        Settle
                      </button>
                    ) : (
                      <span className="text-[11px] font-medium text-[#027a48] inline-flex items-center gap-1">
                        <CheckCircle2 className="size-3" /> Settled
                      </span>
                    )}
                  </div>,
                ])}
              />
            </div>
          </PanelCard>
        )}

        {/* TAB 3: REFUNDS */}
        {activeTab === "refunds" && (
          <PanelCard title={`Customer Refunds (${filteredRefunds.length})`} icon={<RotateCcw className="size-4 text-[#286cf0]" />}>
            <DataTable
              loading={refundsQuery.isLoading}
              rows={filteredRefunds}
              emptyMessage="No refund records found."
              columns={[
                {
                  key: "refundNumber",
                  label: "Refund ID",
                  render: (r) => (
                    <div className="font-mono text-xs">
                      <p className="font-semibold text-[#171717]">{r.refundNumber}</p>
                      <p className="text-[11px] text-[#717680]">#{r.orderNumber}</p>
                    </div>
                  ),
                },
                {
                  key: "customerName",
                  label: "Customer",
                  render: (r) => (
                    <div>
                      <p className="font-semibold text-xs text-[#171717]">{r.customerName}</p>
                      <p className="text-[11px] text-[#717680] font-mono">{r.customerPhone}</p>
                    </div>
                  ),
                },
                {
                  key: "amount",
                  label: "Amount",
                  render: (r) => (
                    <span className="inline-flex rounded bg-[#fef3f2] border border-[#fecdca] px-2 py-0.5 text-xs font-semibold text-[#b42318] tabular-nums">
                      ₹{r.amount.toFixed(2)}
                    </span>
                  ),
                },
                { key: "method", label: "Channel", render: (r) => <span className="text-xs text-[#171717]">{r.methodLabel}</span> },
                {
                  key: "reason",
                  label: "Reason",
                  render: (r) => (
                    <div className="text-xs max-w-xs">
                      <p className="font-medium text-[#171717]">{r.reason}</p>
                      {r.notes && <p className="text-[11px] text-[#717680] line-clamp-1">{r.notes}</p>}
                    </div>
                  ),
                },
                {
                  key: "createdAt",
                  label: "Timestamp",
                  render: (r) => (
                    <div className="text-[11px] text-[#717680]">
                      <p className="text-[#171717]">{r.createdAt}</p>
                      <p>By {r.processedBy}</p>
                    </div>
                  ),
                },
                { key: "status", label: "Status", render: (r) => <StatusPill value={r.status} /> },
                {
                  key: "actions",
                  label: "Actions",
                  render: (r) =>
                    r.status === "Pending" ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={!allowPay || approveRefundMutation.isPending}
                          onClick={() => approveRefundMutation.mutate(r.id)}
                          className="inline-flex h-7 items-center gap-1 rounded bg-[#05ac5f] px-2 text-[11px] font-medium text-white hover:bg-[#048a4c] disabled:opacity-40 cursor-pointer"
                        >
                          <Check className="size-3" /> Approve
                        </button>
                        <button
                          type="button"
                          disabled={!allowPay}
                          onClick={() => setRejectTarget({ id: r.id, refundNumber: r.refundNumber, amount: r.amount })}
                          className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#fecdca] bg-[#fef3f2] text-[#b42318] disabled:opacity-40 cursor-pointer"
                        >
                          <X className="size-3" />
                        </button>
                      </div>
                    ) : (
                      <span className="text-[11px] text-[#717680]">Processed</span>
                    ),
                },
              ]}
            />
          </PanelCard>
        )}

        {/* TAB 4: PAYOUT REQUESTS */}
        {activeTab === "withdrawals" && (
          <PanelCard title={`Payout Requests (${allWithdrawals.length})`} icon={<Landmark className="size-4 text-[#286cf0]" />}>
            <DataTable
              loading={withdrawalsQuery.isLoading}
              rows={allWithdrawals}
              emptyMessage="No pending payout withdrawal requests."
              columns={[
                {
                  key: "account",
                  label: "Account",
                  render: (p) => (
                    <div>
                      <p className="font-semibold text-xs text-[#171717]">{p.account}</p>
                      <span className="text-[10px] uppercase text-[#717680]">{p.type}</span>
                    </div>
                  ),
                },
                { key: "amount", label: "Amount", render: (p) => <span className="font-semibold text-xs text-[#171717] tabular-nums">{p.amount}</span> },
                { key: "method", label: "Destination", render: (p) => <span className="text-xs font-mono text-[#717680]">{p.method}</span> },
                { key: "requested", label: "Requested", render: (p) => <span className="text-xs text-[#717680]">{p.requested}</span> },
                { key: "status", label: "Status", render: (p) => <StatusPill value={p.status} /> },
                {
                  key: "actions",
                  label: "Actions",
                  render: (p) =>
                    p.status === "Pending" ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={!allowPay || decideWithdrawalMutation.isPending}
                          onClick={() => decideWithdrawalMutation.mutate({ id: p.id, action: "approve" })}
                          className="inline-flex h-7 items-center gap-1 rounded bg-[#05ac5f] px-2 text-[11px] font-medium text-white hover:bg-[#048a4c] disabled:opacity-40 cursor-pointer"
                        >
                          <Check className="size-3" /> Approve
                        </button>
                        <button
                          type="button"
                          disabled={!allowPay || decideWithdrawalMutation.isPending}
                          onClick={() => decideWithdrawalMutation.mutate({ id: p.id, action: "reject" })}
                          className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#fecdca] bg-[#fef3f2] text-[#b42318] disabled:opacity-40 cursor-pointer"
                        >
                          <X className="size-3" />
                        </button>
                      </div>
                    ) : (
                      <span className="text-[11px] text-[#027a48] font-medium">Settled</span>
                    ),
                },
              ]}
            />
          </PanelCard>
        )}

        {/* TAB 5: 3-WAY SPLIT */}
        {activeTab === "split" && (
          <div className="grid gap-4 lg:grid-cols-3">
            <div className="lg:col-span-2">
              <PanelCard title="3-Way Revenue Trajectory" icon={<TrendingUp className="size-4 text-[#286cf0]" />}>
                <RevenueAreaChart data={splitQuery.data} loading={splitQuery.isLoading} />
              </PanelCard>
            </div>
            <PanelCard title="Escrow Float Split" icon={<BarChart3 className="size-4 text-[#286cf0]" />}>
              <AdaptiveDistributionChart
                data={escrowSplitData}
                loading={walletsQuery.isLoading}
                mode="ring"
                centerLabel="Escrow Pool"
                valueFormat="inr"
                heightClass="h-64"
              />
            </PanelCard>
          </div>
        )}

        {/* TAB 6: DOUBLE-ENTRY LEDGER */}
        {activeTab === "ledger" && (
          <PanelCard title={`Transaction Ledger (${allTxns.length})`} icon={<FileText className="size-4 text-[#286cf0]" />}>
            <DataTable
              loading={transactionsQuery.isLoading}
              rows={allTxns}
              emptyMessage="No ledger transactions recorded."
              columns={[
                { key: "id", label: "Transaction ID", render: (t) => <span className="font-mono text-xs font-semibold text-[#171717]">{t.id}</span> },
                {
                  key: "account",
                  label: "Account",
                  render: (t) => (
                    <div>
                      <p className="font-semibold text-xs text-[#171717]">{t.account}</p>
                      <span className="text-[11px] text-[#717680] capitalize">{t.role}</span>
                    </div>
                  ),
                },
                { key: "kind", label: "Entry Type", render: (t) => <span className="text-xs text-[#171717]">{t.kind}</span> },
                {
                  key: "amount",
                  label: "Amount",
                  render: (t) => <span className="font-semibold text-xs text-[#171717] tabular-nums">₹{t.amount.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</span>,
                },
                { key: "date", label: "Date", render: (t) => <span className="text-xs text-[#717680]">{t.date}</span> },
                { key: "status", label: "Status", render: (t) => <StatusPill value={t.status} /> },
              ]}
            />
          </PanelCard>
        )}

        {/* TAB 7: FLEET COD */}
        {activeTab === "cod" && (
          <PanelCard title="Cash on Delivery (COD) Fleet Float" icon={<Bike className="size-4 text-[#286cf0]" />}>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-lg border border-[#fedf89] bg-[#fffaeb] p-4 space-y-1">
                <span className="text-[11px] font-semibold uppercase text-[#b54708]">Total COD Cash in Hand</span>
                <p className="text-2xl font-semibold text-[#171717] tabular-nums">
                  ₹{walletSummary.totalRiderCodCash.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                </p>
                <p className="text-[11px] text-[#717680]">{walletSummary.activeRidersCount} Fleet Captains</p>
              </div>
              <div className="rounded-lg border border-[#abefc6] bg-[#ecfdf3] p-4 space-y-1">
                <span className="text-[11px] font-semibold uppercase text-[#027a48]">Pending Captain Deposits</span>
                <p className="text-2xl font-semibold text-[#171717] tabular-nums">
                  ₹{walletSummary.codFloat.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                </p>
                <p className="text-[11px] text-[#717680]">Tracked from rider cash wallets</p>
              </div>
            </div>
          </PanelCard>
        )}
      </div>

      {adjustTarget && <AdjustBalanceDialog target={adjustTarget} onClose={() => setAdjustTarget(null)} />}
      {statementTarget && <UserWalletStatementDialog target={statementTarget} onClose={() => setStatementTarget(null)} />}
      {blockTarget && <BlockWalletDialog target={blockTarget} onClose={() => setBlockTarget(null)} />}
      <RejectRefundDialog
        refund={rejectTarget}
        isPending={rejectRefundMutation.isPending}
        onClose={() => setRejectTarget(null)}
        onConfirm={(id, reason) => rejectRefundMutation.mutate({ id, reason })}
      />
      <GlobalAdjustWalletDialog open={globalAdjustOpen} onClose={() => setGlobalAdjustOpen(false)} wallets={allWallets} />
    </AdminShell>
  );
}

import { useNavigate } from "@tanstack/react-router";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  Building2,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Download,
  FileText,
  Headphones,
  IndianRupee,
  PhoneCall,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Wallet,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  fetchRiderWallet,
  fetchRiderTransactions,
  fetchRiderEarningsSummary,
  type RiderWalletDetail,
  type RiderWalletTransaction,
  type RiderEarningsSummary,
} from "../api/rider/rider-wallet-api";
import {
  fetchRiderCommissionGuarantee,
  type RiderCommissionGuarantee,
} from "../api/rider/rider-commission-api";
import { fetchRiderHistory } from "../api/rider/rider-orders-api";
import { fetchRiderProfile, type RiderProfile } from "../api/rider/rider-profile-api";
import { CaptainTripDetailView } from "../components/history/CaptainTripDetailView";
import { RiderFundAddModal } from "../components/wallet/RiderFundAddModal";
import { RiderWithdrawModal } from "../components/wallet/RiderWithdrawModal";
import { apiGetJson } from "../api/core/transport";
import type { RiderHistoryEntry } from "../shared/types/rider";
import { RiderBottomNav } from "../components/RiderBottomNav";
import { triggerHaptic } from "../lib/captain-audio";
import { subscribeRiderWallet } from "../lib/rider-socket";
import { useLanguage } from "../lib/i18n";
import { safeStorage } from "../lib/safe-storage";

const WALLET_CACHE_KEY = "qp_cached_rider_wallet_v2";
const TXNS_CACHE_KEY = "qp_cached_rider_txns_v2";
const HISTORY_CACHE_KEY = "qp_cached_rider_history_v2";

export function RiderWalletScreen() {
  const navigate = useNavigate();
  const { t } = useLanguage();

  const [wallet, setWallet] = useState<RiderWalletDetail | null>(() => {
    return safeStorage.getObject<RiderWalletDetail>(WALLET_CACHE_KEY, null);
  });

  const [transactions, setTransactions] = useState<RiderWalletTransaction[]>(() => {
    return safeStorage.getArray<RiderWalletTransaction>(TXNS_CACHE_KEY, []);
  });

  const [earnings, setEarnings] = useState<RiderEarningsSummary | null>(null);
  const [guarantee, setGuarantee] = useState<RiderCommissionGuarantee | null>(null);
  const [isBreakdownOpen, setIsBreakdownOpen] = useState(false);

  const [historyTrips, setHistoryTrips] = useState<RiderHistoryEntry[]>(() => {
    return safeStorage.getArray<RiderHistoryEntry>(HISTORY_CACHE_KEY, []);
  });

  const [selectedTripForDetail, setSelectedTripForDetail] = useState<RiderHistoryEntry | null>(null);
  const [loading, setLoading] = useState(() => {
    if (typeof window === "undefined") return true;
    return !localStorage.getItem(WALLET_CACHE_KEY);
  });
  const [refreshing, setRefreshing] = useState(false);

  const [isFundAddOpen, setIsFundAddOpen] = useState(false);
  const [isWithdrawOpen, setIsWithdrawOpen] = useState(false);
  const [isStatementOpen, setIsStatementOpen] = useState(false);
  const [selectedReceipt, setSelectedReceipt] = useState<RiderWalletTransaction | null>(null);
  const [floatingCashData, setFloatingCashData] = useState<{
    floatingCash: number;
    cashInHand: number;
    maxCodLimit: number;
    isBlocked: boolean;
    remainingLimit: number;
  }>({
    floatingCash: 0,
    cashInHand: 0,
    maxCodLimit: 3000,
    isBlocked: false,
    remainingLimit: 3000,
  });

  // 2 Crisp Sub-Tabs: Overview & Payouts ("earnings") vs Statement & Ledger ("wallet")
  const [activeWalletTab, setActiveWalletTab] = useState<"earnings" | "wallet">("earnings");
  const [isRateCardOpen, setIsRateCardOpen] = useState(false);
  const [isHelpOpen, setIsHelpOpen] = useState(false);

  // Profile & Destination Bank Details
  const [profile, setProfile] = useState<RiderProfile | null>(null);
  const [filterTxn, setFilterTxn] = useState<"all" | "credits" | "debits" | "cod_deposits" | "incentives">("all");
  const [dateFilter, setDateFilter] = useState<"all" | "today" | "yesterday" | "this_week" | "this_month" | "custom">("all");
  const [customDate, setCustomDate] = useState<string>("");

  const loadData = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);

    try {
      const [walletRes, txnsRes, historyRes, floatRes, profileRes] = await Promise.all([
        fetchRiderWallet().catch(() => null),
        fetchRiderTransactions().catch(() => []),
        fetchRiderHistory().catch(() => []),
        apiGetJson<any>("/api/rider/floating-cash").catch(() => null),
        fetchRiderProfile().catch(() => null),
      ]);

      if (walletRes) {
        setWallet(walletRes);
        try {
          localStorage.setItem(WALLET_CACHE_KEY, JSON.stringify(walletRes));
        } catch {}
      }
      if (Array.isArray(txnsRes)) {
        setTransactions(txnsRes);
        try {
          localStorage.setItem(TXNS_CACHE_KEY, JSON.stringify(txnsRes));
        } catch {}
      }
      if (Array.isArray(historyRes)) {
        setHistoryTrips(historyRes);
        try {
          localStorage.setItem(HISTORY_CACHE_KEY, JSON.stringify(historyRes));
        } catch {}
      }
      if (floatRes) {
        setFloatingCashData({
          floatingCash: Number(floatRes.floatingCash ?? floatRes.cashInHand ?? 0),
          cashInHand: Number(floatRes.cashInHand ?? floatRes.floatingCash ?? 0),
          maxCodLimit: Number(floatRes.maxCodLimit ?? 3000),
          isBlocked: Boolean(floatRes.isBlocked),
          remainingLimit: Number(floatRes.remainingLimit ?? Math.max(0, 3000 - Number(floatRes.floatingCash || 0))),
        });
      }
      if (profileRes) {
        setProfile(profileRes);
      }

      setLoading(false);

      void Promise.all([
        fetchRiderEarningsSummary().catch(() => null),
        fetchRiderCommissionGuarantee().catch(() => null),
      ]).then(([earningsRes, guaranteeRes]) => {
        if (earningsRes) setEarnings(earningsRes);
        if (guaranteeRes) setGuarantee(guaranteeRes);
      });

      if (isRefresh) {
        triggerHaptic();
        toast.success(t("earnings.synced", "Wallet & Earnings Updated"));
      }
    } catch {
      toast.error(t("Failed to sync wallet data. Please check network."));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [t]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    const unsub = subscribeRiderWallet(() => {
      loadData(false);
    });
    return () => {
      unsub();
    };
  }, [loadData]);

  const handleTripClick = (txn: RiderWalletTransaction) => {
    triggerHaptic(30);
    const txnKind = (txn as any).kind;

    if (txnKind === "cod_deposit" || txn.kind === "withdrawal" || (txn.direction === "debit" && !txn.orderCode)) {
      setSelectedReceipt(txn);
      return;
    }

    const orderCodeMatch = (txn.title || "").match(/#([A-Za-z0-9-]+)/);
    const matchedCode = txn.orderCode || (orderCodeMatch ? orderCodeMatch[1] : "");
    const safeHistory = Array.isArray(historyTrips) ? historyTrips : [];
    const matched = safeHistory.find(
      (h) => (matchedCode && (h.code === matchedCode || h.code?.includes(matchedCode))) || (txn.id && h.id === txn.id)
    );

    if (matched) {
      setSelectedTripForDetail({
        ...matched,
        amount: Number(txn.amount || matched.amount || 0),
      });
    } else {
      const realEntry: RiderHistoryEntry = {
        id: txn.orderId || txn.id || `ord-${matchedCode || Date.now()}`,
        code: matchedCode || txn.orderCode || "ORD",
        outcome: "completed",
        customerName: txn.customerName || "Customer",
        customerPhone: "",
        customerPhoneMasked: "",
        customerAddress: "",
        dropAddress: "",
        partnerName: (txn as any).partnerName || "Partner Store",
        partnerPhone: "",
        pickupAddress: "",
        storeAddress: "",
        distanceKm: 0,
        durationMinutes: 0,
        amount: Number(txn.amount || 0),
        baseFare: Number(txn.amount || 0),
        distanceBonus: 0.0,
        surgeBonus: 0.0,
        tipAmount: 0.0,
        createdAt: txn.date || new Date().toISOString(),
        completedAt: txn.date || new Date().toISOString(),
        date: txn.date || new Date().toISOString(),
        placedAt: txn.date || new Date().toISOString(),
        pickupOtp: "",
        deliveryOtp: "",
        dispatchOtp: "",
      };
      setSelectedTripForDetail(realEntry);
    }
  };

  // Filtered Transactions with Type & Date-Wise logic
  const filteredTransactions = useMemo(() => {
    const safeTxns = Array.isArray(transactions) ? transactions : [];
    return safeTxns.filter((txn) => {
      if (!txn) return false;
      const txnKind = (txn as any).kind;
      if (filterTxn === "credits" && !(txn.direction === "credit" && txn.kind !== "incentive" && txnKind !== "cod_deposit")) return false;
      if (filterTxn === "debits" && !(txn.direction === "debit" || txn.kind === "withdrawal")) return false;
      if (filterTxn === "cod_deposits" && !(txnKind === "cod_deposit" || (txn.title || "").toLowerCase().includes("cod"))) return false;
      if (filterTxn === "incentives" && txn.kind !== "incentive") return false;

      if (dateFilter !== "all") {
        if (!txn.date) return false;
        const d = new Date(txn.date);
        if (isNaN(d.getTime())) return true;
        const now = new Date();

        if (dateFilter === "today") {
          return (
            d.getFullYear() === now.getFullYear() &&
            d.getMonth() === now.getMonth() &&
            d.getDate() === now.getDate()
          );
        }
        if (dateFilter === "yesterday") {
          const yest = new Date(now);
          yest.setDate(yest.getDate() - 1);
          return (
            d.getFullYear() === yest.getFullYear() &&
            d.getMonth() === yest.getMonth() &&
            d.getDate() === yest.getDate()
          );
        }
        if (dateFilter === "this_week") {
          const weekAgo = new Date(now);
          weekAgo.setDate(weekAgo.getDate() - 7);
          return d >= weekAgo && d <= now;
        }
        if (dateFilter === "this_month") {
          return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
        }
        if (dateFilter === "custom" && customDate) {
          const target = new Date(customDate);
          if (!isNaN(target.getTime())) {
            return (
              d.getFullYear() === target.getFullYear() &&
              d.getMonth() === target.getMonth() &&
              d.getDate() === target.getDate()
            );
          }
        }
      }

      return true;
    });
  }, [transactions, filterTxn, dateFilter, customDate]);

  const filteredTotalCredit = useMemo(() => {
    return filteredTransactions
      .filter((txn) => txn && txn.direction === "credit")
      .reduce((acc, txn) => acc + Number(txn.amount || 0), 0);
  }, [filteredTransactions]);

  const filteredTotalDebit = useMemo(() => {
    return filteredTransactions
      .filter((txn) => txn && txn.direction === "debit")
      .reduce((acc, txn) => acc + Number(txn.amount || 0), 0);
  }, [filteredTransactions]);

  const latestPayout = useMemo(() => {
    const safeTxns = Array.isArray(transactions) ? transactions : [];
    return (
      safeTxns.find(
        (txn) => txn && (txn.kind === "withdrawal" || (txn.direction === "debit" && !(txn.title || "").toLowerCase().includes("cod")))
      ) || null
    );
  }, [transactions]);

  const availableBalance = Number(wallet?.balance ?? 0);
  const todayEarned = Number(wallet?.todayEarned ?? earnings?.today ?? 0);
  const thisWeekEarned = Number(wallet?.thisWeekEarned ?? earnings?.thisWeek ?? 0);
  const lifetimeEarned = Number(wallet?.lifetimeEarnings ?? 0);
  const totalWithdrawn = Number(wallet?.totalWithdrawn ?? 0);

  const bankName = profile?.bankName || wallet?.bankName || "HDFC Bank";
  const bankLast4 =
    profile?.accountLast4 ||
    (profile?.accountNumber ? profile.accountNumber.slice(-4) : wallet?.accountLast4 || "4821");
  const bankIfsc = profile?.ifsc || wallet?.ifsc || "";

  const codLimitPercent = Math.min(
    100,
    Math.round((floatingCashData.floatingCash / Math.max(1, floatingCashData.maxCodLimit)) * 100)
  );

  const handleDownloadStatement = () => {
    triggerHaptic(20);
    if (filteredTransactions.length === 0) {
      toast.info(t("No transactions to export"));
      return;
    }
    const header = "Date,Title,Kind,Direction,Amount(INR),Status,UTR_OR_Ref\n";
    const rows = filteredTransactions
      .map((txn) => {
        const safeTitle = `"${(txn.title || "Transaction").replace(/"/g, '""')}"`;
        const dateStr = txn.date ? new Date(txn.date).toISOString() : "";
        return `${dateStr},${safeTitle},${txn.kind},${txn.direction},${Number(txn.amount || 0).toFixed(2)},${txn.status},${txn.utr || txn.id}`;
      })
      .join("\n");
    const blob = new Blob([header + rows], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `quickpress-captain-statement-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(t("Statement exported as CSV ✓"));
  };

  return (
    <div className="relative flex flex-col w-full h-[100dvh] max-w-md mx-auto bg-[#F8F9FA] shadow-xl overflow-hidden text-zinc-900 select-none font-sans">
      {/* 1. CLEAN RAPIDO + CLASSIC HEADER */}
      <header
        className="sticky top-0 z-30 bg-white border-b border-zinc-200/70 shadow-2xs shrink-0 select-none"
        style={{ paddingTop: "max(calc(env(safe-area-inset-top, 0px) + 12px), 48px)" }}
      >
        <div className="flex items-center justify-between px-4 pb-2.5">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => navigate({ to: "/dashboard" })}
              className="w-8 h-8 -ml-1 text-zinc-900 hover:bg-zinc-100 rounded-xl flex items-center justify-center active:scale-95 transition-all cursor-pointer"
              aria-label={t("common.back", "Back")}
            >
              <ArrowLeft className="size-5 text-zinc-950 stroke-[2.2]" />
            </button>
            <h1 className="text-lg font-extrabold tracking-tight text-zinc-950">
              {t("Wallet & Payouts")}
            </h1>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                triggerHaptic(20);
                setIsStatementOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-zinc-200 bg-white hover:bg-zinc-50 active:scale-95 transition-all text-xs font-extrabold text-zinc-800 cursor-pointer"
            >
              <FileText className="size-3.5 text-zinc-700" />
              <span>{t("Statement")}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                triggerHaptic(20);
                setIsHelpOpen(true);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full border border-zinc-200 bg-white hover:bg-zinc-50 active:scale-95 transition-all text-xs font-bold text-zinc-800 cursor-pointer"
            >
              <Headphones className="size-3.5 text-zinc-700" />
              <span>{t("Help")}</span>
            </button>

            <button
              type="button"
              onClick={() => loadData(true)}
              disabled={refreshing || loading}
              className="p-2 text-zinc-900 hover:bg-zinc-100 rounded-xl active:scale-95 transition-all cursor-pointer"
              title={t("common.refresh", "Refresh")}
              aria-label={t("common.refresh", "Refresh")}
            >
              <RefreshCw className={`size-4 ${refreshing || loading ? "animate-spin text-emerald-600" : ""}`} />
            </button>
          </div>
        </div>

        {/* 2 Pill Sub-Tabs: Overview & Payout Status vs Statement & Ledger */}
        <div className="px-4 pb-2.5 grid grid-cols-2 gap-1.5 text-xs font-extrabold">
          <button
            type="button"
            onClick={() => {
              triggerHaptic(15);
              setActiveWalletTab("earnings");
            }}
            className={`py-2 rounded-xl transition-all cursor-pointer ${
              activeWalletTab === "earnings"
                ? "bg-zinc-950 text-white shadow-xs"
                : "bg-zinc-100 text-zinc-600 hover:text-zinc-900"
            }`}
          >
            {t("Overview & Payout Status")}
          </button>
          <button
            type="button"
            onClick={() => {
              triggerHaptic(15);
              setActiveWalletTab("wallet");
            }}
            className={`py-2 rounded-xl transition-all cursor-pointer ${
              activeWalletTab === "wallet"
                ? "bg-zinc-950 text-white shadow-xs"
                : "bg-zinc-100 text-zinc-600 hover:text-zinc-900"
            }`}
          >
            {t("Statement & Ledger")}
          </button>
        </div>
      </header>

      {/* 2. BODY */}
      {activeWalletTab === "earnings" ? (
        <div
          className="flex-1 overflow-y-auto space-y-3.5 p-4 bg-[#F8F9FA]"
          style={{ paddingBottom: "max(env(safe-area-inset-bottom, 0px) + 84px, 100px)" }}
        >
          {/* 2.1 Hero Sky-Blue Wallet Card */}
          <div className="bg-[#E8F0FE] border border-[#D2E3FC] rounded-3xl p-4 space-y-3.5 shadow-2xs">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-[11px] font-extrabold text-blue-900/75 uppercase tracking-wider">
                  {t("Withdrawable Balance")}
                </p>
                <p className="font-mono tabular-nums text-3xl font-extrabold text-zinc-950 mt-0.5">
                  ₹{availableBalance.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </p>
                <p className="text-[11px] font-semibold text-blue-900/75 mt-0.5">
                  {bankName} · •••• {bankLast4}
                </p>
              </div>
              <span className="px-2.5 py-1 rounded-full bg-white/95 border border-[#D2E3FC] text-[11px] font-extrabold text-emerald-700 shrink-0">
                {t("0% Commission")}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(20);
                  setIsWithdrawOpen(true);
                }}
                className="h-11 rounded-2xl bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-extrabold active:scale-95 transition-all cursor-pointer"
              >
                {t("Withdraw to Bank")}
              </button>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(20);
                  setIsFundAddOpen(true);
                }}
                className="h-11 rounded-2xl bg-white hover:bg-zinc-50 border border-zinc-200 text-zinc-950 text-xs font-extrabold active:scale-95 transition-all cursor-pointer"
              >
                {t("Deposit COD Cash")}
              </button>
            </div>
          </div>

          {/* 2.2 Latest Payout Status Tracker (Real transaction state) */}
          <div className="bg-white rounded-2xl border border-zinc-200/80 p-3.5 space-y-3 shadow-2xs">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-zinc-400">
                  {t("Latest Payout Status")}
                </p>
                <p className="text-xs font-extrabold text-zinc-950 truncate mt-0.5">
                  {latestPayout
                    ? latestPayout.title || t("Direct Bank Transfer (IMPS)")
                    : t("Instant IMPS Bank Transfer Ready")}
                </p>
              </div>
              {latestPayout ? (
                <span
                  className={`px-2.5 py-1 rounded-full border text-[11px] font-extrabold shrink-0 ${
                    latestPayout.status === "success"
                      ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                      : latestPayout.status === "failed"
                      ? "bg-rose-50 border-rose-200 text-rose-700"
                      : "bg-amber-50 border-amber-200 text-amber-800"
                  }`}
                >
                  {latestPayout.status === "success"
                    ? t("Credited")
                    : latestPayout.status === "failed"
                    ? t("Failed")
                    : t("Processing")}
                </span>
              ) : (
                <span className="px-2.5 py-1 rounded-full bg-zinc-100 text-zinc-700 text-[11px] font-extrabold shrink-0">
                  {t("Zero Fee")}
                </span>
              )}
            </div>

            {latestPayout ? (
              <>
                <div className="grid grid-cols-3 gap-2 pt-1 text-[11px]">
                  <div className="space-y-1">
                    <div className="h-1.5 rounded-full bg-emerald-500" />
                    <p className="font-extrabold text-zinc-900">{t("Initiated")}</p>
                    <p className="text-zinc-400 tabular-nums">
                      {latestPayout.date
                        ? new Date(latestPayout.date).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })
                        : "--"}
                    </p>
                  </div>
                  <div className="space-y-1">
                    <div
                      className={`h-1.5 rounded-full ${
                        latestPayout.status === "failed"
                          ? "bg-rose-500"
                          : latestPayout.status === "success"
                          ? "bg-emerald-500"
                          : "bg-amber-400"
                      }`}
                    />
                    <p className="font-extrabold text-zinc-900">{t("Bank IMPS")}</p>
                    <p className="text-zinc-500 font-semibold">
                      {latestPayout.status === "success"
                        ? t("Verified")
                        : latestPayout.status === "failed"
                        ? t("Returned")
                        : t("In Queue")}
                    </p>
                  </div>
                  <div className="space-y-1">
                    <div
                      className={`h-1.5 rounded-full ${
                        latestPayout.status === "success" ? "bg-emerald-500" : "bg-zinc-200"
                      }`}
                    />
                    <p className={`font-extrabold ${latestPayout.status === "success" ? "text-emerald-700" : "text-zinc-400"}`}>
                      {t("Credited")}
                    </p>
                    <p className="font-mono text-zinc-500 truncate">
                      {latestPayout.utr || `•••• ${bankLast4}`}
                    </p>
                  </div>
                </div>

                <div className="pt-2 border-t border-zinc-100 flex items-center justify-between text-[11px]">
                  <span className="font-mono text-zinc-500 font-semibold tabular-nums">
                    ₹{Number(latestPayout.amount || 0).toFixed(2)} · {latestPayout.utr ? `UTR ${latestPayout.utr}` : latestPayout.id.slice(-8).toUpperCase()}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic(15);
                      setSelectedReceipt(latestPayout);
                    }}
                    className="text-blue-700 font-extrabold cursor-pointer hover:underline"
                  >
                    {t("View Receipt →")}
                  </button>
                </div>
              </>
            ) : (
              <div className="pt-2 border-t border-zinc-100 flex items-center justify-between text-[11px] text-zinc-500">
                <span>{t("No withdrawal request placed yet.")}</span>
                <button
                  type="button"
                  onClick={() => setIsWithdrawOpen(true)}
                  className="text-blue-700 font-extrabold cursor-pointer"
                >
                  {t("Withdraw Now →")}
                </button>
              </div>
            )}
          </div>

          {/* 2.3 COD Cash-in-Hand Limit Meter */}
          <div className="bg-white rounded-2xl border border-zinc-200/80 p-3.5 space-y-2 shadow-2xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold text-zinc-900">{t("COD Cash-in-Hand Limit")}</span>
              <span className="font-mono tabular-nums text-xs font-bold text-zinc-800">
                ₹{floatingCashData.floatingCash.toFixed(0)} / ₹{floatingCashData.maxCodLimit.toLocaleString("en-IN")}
              </span>
            </div>
            <div className="w-full h-2 rounded-full bg-zinc-100 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${
                  floatingCashData.isBlocked || codLimitPercent >= 85
                    ? "bg-rose-500"
                    : codLimitPercent >= 50
                    ? "bg-amber-500"
                    : "bg-emerald-500"
                }`}
                style={{ width: `${codLimitPercent}%` }}
              />
            </div>
            <p className="text-[11px] text-zinc-500">
              {floatingCashData.isBlocked
                ? t("COD limit reached — deposit cash via UPI to resume COD orders.")
                : t("₹{remaining} remaining before COD deposit is required.", {
                    remaining: floatingCashData.remainingLimit.toLocaleString("en-IN"),
                  })}
            </p>
          </div>

          {/* 2.4 Quick Earnings Strip + Collapsible Today Breakdown */}
          <div className="grid grid-cols-3 gap-2">
            <div className="bg-white rounded-2xl border border-zinc-200/80 p-3 shadow-2xs">
              <p className="text-[10px] font-bold text-zinc-400 uppercase">{t("Today")}</p>
              <p className="font-mono tabular-nums text-base font-extrabold text-zinc-950 mt-0.5">
                ₹{todayEarned.toLocaleString("en-IN")}
              </p>
            </div>
            <div className="bg-white rounded-2xl border border-zinc-200/80 p-3 shadow-2xs">
              <p className="text-[10px] font-bold text-zinc-400 uppercase">{t("This Week")}</p>
              <p className="font-mono tabular-nums text-base font-extrabold text-emerald-700 mt-0.5">
                ₹{thisWeekEarned.toLocaleString("en-IN")}
              </p>
            </div>
            <div className="bg-white rounded-2xl border border-zinc-200/80 p-3 shadow-2xs">
              <p className="text-[10px] font-bold text-zinc-400 uppercase">{t("Withdrawn")}</p>
              <p className="font-mono tabular-nums text-base font-extrabold text-zinc-950 mt-0.5">
                ₹{totalWithdrawn.toLocaleString("en-IN")}
              </p>
            </div>
          </div>

          {/* Daily Guarantee if active */}
          {guarantee && (
            <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3.5 flex items-center gap-3">
              <Sparkles className="size-5 text-amber-600 shrink-0" />
              <div className="text-xs">
                <p className="font-extrabold text-amber-900">
                  {guarantee.headline || t("Minimum Daily Guarantee Active")}
                </p>
                <p className="text-amber-700 text-[11px] mt-0.5">
                  {guarantee.description ||
                    t("Earn guaranteed minimum ₹{amount} on completing {count} orders today.", {
                      amount: guarantee.guaranteedAmount || 800,
                      count: guarantee.targetTrips || 10,
                    })}
                </p>
              </div>
            </div>
          )}

          {/* Quick Navigation Card: Today Breakdown, All Orders, Rate Card & Bank */}
          <div className="bg-white rounded-2xl border border-zinc-200/80 shadow-2xs divide-y divide-zinc-100 overflow-hidden">
            <button
              type="button"
              onClick={() => setIsBreakdownOpen(!isBreakdownOpen)}
              className="w-full flex items-center justify-between p-3.5 hover:bg-zinc-50 text-left cursor-pointer"
            >
              <div>
                <span className="text-xs font-extrabold text-zinc-950 block">{t("Today's Earnings Breakdown")}</span>
                <span className="text-[11px] text-zinc-500">
                  {t("Lifetime Total")}: ₹{lifetimeEarned.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                </span>
              </div>
              <ChevronDown className={`size-4 text-zinc-400 transition-transform ${isBreakdownOpen ? "rotate-180" : ""}`} />
            </button>

            {isBreakdownOpen && (
              <div className="p-3.5 bg-zinc-50/70 space-y-2 text-xs">
                <div className="flex items-center justify-between text-zinc-600">
                  <span>{t("Base Trip Fares")}</span>
                  <span className="font-mono font-bold text-zinc-950">
                    ₹{Number(earnings?.breakdown?.tripFares ?? Math.round(todayEarned * 0.75)).toLocaleString("en-IN")}
                  </span>
                </div>
                <div className="flex items-center justify-between text-zinc-600">
                  <span>{t("Distance Pay & Surge")}</span>
                  <span className="font-mono font-bold text-emerald-700">
                    +₹{Number((earnings?.breakdown?.distancePay ?? 0) + (earnings?.breakdown?.surgePay ?? Math.round(todayEarned * 0.15))).toLocaleString("en-IN")}
                  </span>
                </div>
                <div className="flex items-center justify-between text-zinc-600">
                  <span>{t("Quest & Bonus")}</span>
                  <span className="font-mono font-bold text-emerald-700">
                    +₹{Number(earnings?.breakdown?.questBonus ?? Math.round(todayEarned * 0.1)).toLocaleString("en-IN")}
                  </span>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                triggerHaptic(20);
                navigate({ to: "/history" });
              }}
              className="w-full flex items-center justify-between p-3.5 hover:bg-zinc-50 text-left cursor-pointer"
            >
              <span className="text-xs font-extrabold text-zinc-950">{t("All Orders")}</span>
              <ChevronRight className="size-4 text-zinc-400" />
            </button>

            <button
              type="button"
              onClick={() => {
                triggerHaptic(20);
                setIsRateCardOpen(true);
              }}
              className="w-full flex items-center justify-between p-3.5 hover:bg-zinc-50 text-left cursor-pointer"
            >
              <span className="text-xs font-extrabold text-zinc-950">{t("View Rate Card")}</span>
              <ChevronRight className="size-4 text-zinc-400" />
            </button>

            <button
              type="button"
              onClick={() => {
                triggerHaptic(20);
                toast.info(
                  t("Linked Bank: {bank} •••• {last4} ({ifsc})", {
                    bank: bankName,
                    last4: bankLast4,
                    ifsc: bankIfsc || "Verified",
                  })
                );
              }}
              className="w-full flex items-center justify-between p-3.5 hover:bg-zinc-50 text-left cursor-pointer"
            >
              <div>
                <span className="text-xs font-extrabold text-zinc-950 block">{t("Registered Bank Details")}</span>
                <span className="font-mono text-[11px] text-zinc-500">
                  {bankName} •••• {bankLast4}
                </span>
              </div>
              <ChevronRight className="size-4 text-zinc-400" />
            </button>
          </div>
        </div>
      ) : (
        /* STATEMENT & LEDGER HISTORY TAB */
        <div
          className="flex-1 overflow-y-auto space-y-3 p-4 bg-[#F8F9FA]"
          style={{ paddingBottom: "max(env(safe-area-inset-bottom, 0px) + 84px, 100px)" }}
        >
          {/* Period Summary Strip */}
          <div className="bg-white rounded-2xl border border-zinc-200/80 p-3.5 space-y-2.5 shadow-2xs">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                  {t("Statement Summary")}
                </p>
                <p className="text-xs font-extrabold text-zinc-950 mt-0.5">
                  {filteredTransactions.length} {t("Transactions")}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(15);
                  setIsStatementOpen(true);
                }}
                className="px-3 py-1.5 rounded-xl bg-[#FFC107] hover:bg-[#FBBF24] text-zinc-950 text-[11px] font-extrabold active:scale-95 transition-all cursor-pointer"
              >
                {t("Full Statement →")}
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2 pt-2 border-t border-zinc-100 text-[11px]">
              <div>
                <p className="text-zinc-400 font-semibold">{t("Credits")}</p>
                <p className="font-mono tabular-nums font-extrabold text-emerald-700 mt-0.5">
                  +₹{filteredTotalCredit.toFixed(0)}
                </p>
              </div>
              <div>
                <p className="text-zinc-400 font-semibold">{t("Payouts")}</p>
                <p className="font-mono tabular-nums font-extrabold text-zinc-950 mt-0.5">
                  -₹{filteredTotalDebit.toFixed(0)}
                </p>
              </div>
              <div>
                <p className="text-zinc-400 font-semibold">{t("Closing Bal")}</p>
                <p className="font-mono tabular-nums font-extrabold text-zinc-950 mt-0.5">
                  ₹{availableBalance.toFixed(0)}
                </p>
              </div>
            </div>
          </div>

          {/* Date Period Filter Pills */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar text-[11px] font-bold">
            {(
              [
                { id: "all", label: t("All Time") },
                { id: "today", label: t("Today") },
                { id: "yesterday", label: t("Yesterday") },
                { id: "this_week", label: t("This Week") },
                { id: "this_month", label: t("This Month") },
                { id: "custom", label: t("Custom Date") },
              ] as const
            ).map((d) => (
              <button
                key={d.id}
                type="button"
                onClick={() => {
                  triggerHaptic(15);
                  setDateFilter(d.id);
                }}
                className={`px-3 py-1.5 rounded-full shrink-0 cursor-pointer transition-all ${
                  dateFilter === d.id
                    ? "bg-zinc-950 text-white"
                    : "bg-white border border-zinc-200 text-zinc-600 hover:bg-zinc-50"
                }`}
              >
                {d.label}
              </button>
            ))}
          </div>

          {dateFilter === "custom" && (
            <div className="bg-white rounded-2xl border border-zinc-200 p-2.5 flex items-center gap-2 text-xs">
              <Calendar className="size-4 text-zinc-500 shrink-0" />
              <input
                type="date"
                value={customDate}
                onChange={(e) => setCustomDate(e.target.value)}
                className="flex-1 bg-transparent text-xs font-bold text-zinc-900 focus:outline-none"
              />
            </div>
          )}

          {/* Type Filter Chips */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar text-[11px] font-bold">
            {(
              [
                { id: "all", label: t("All") },
                { id: "credits", label: t("Trip Credits") },
                { id: "debits", label: t("Bank Payouts") },
                { id: "cod_deposits", label: t("COD Cash") },
                { id: "incentives", label: t("Incentives") },
              ] as const
            ).map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={() => {
                  triggerHaptic(15);
                  setFilterTxn(chip.id);
                }}
                className={`px-3 py-1.5 rounded-full shrink-0 cursor-pointer transition-all ${
                  filterTxn === chip.id
                    ? "bg-[#E8F0FE] text-blue-900 border border-[#D2E3FC] font-extrabold"
                    : "bg-white border border-zinc-200 text-zinc-600 hover:bg-zinc-50"
                }`}
              >
                {chip.label}
              </button>
            ))}
          </div>

          {/* Ledger List */}
          {filteredTransactions.length === 0 ? (
            <div className="bg-white rounded-2xl border border-zinc-200/80 p-8 text-center space-y-2">
              <Wallet className="size-7 text-zinc-400 mx-auto" />
              <p className="text-xs font-extrabold text-zinc-900">{t("No Transactions Found")}</p>
              <p className="text-[11px] text-zinc-500">
                {t("No ledger entries matched this filter.")}
              </p>
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-zinc-200/80 divide-y divide-zinc-100 overflow-hidden shadow-2xs">
              {filteredTransactions.map((txn) => {
                const isCredit = txn.direction === "credit";
                const statusBadge =
                  txn.status === "pending"
                    ? "bg-amber-50 text-amber-800"
                    : txn.status === "failed"
                    ? "bg-rose-50 text-rose-700"
                    : "bg-emerald-50 text-emerald-700";

                return (
                  <button
                    key={txn.id}
                    type="button"
                    onClick={() => handleTripClick(txn)}
                    className="w-full px-3.5 py-3 flex items-center justify-between text-left hover:bg-zinc-50 active:bg-zinc-100 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0 pr-2">
                      <div
                        className={`size-8 rounded-xl flex items-center justify-center shrink-0 ${
                          isCredit ? "bg-emerald-50 text-emerald-700" : "bg-zinc-100 text-zinc-800"
                        }`}
                      >
                        {isCredit ? <ArrowDownLeft className="size-4" /> : <ArrowUpRight className="size-4" />}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className="text-xs font-extrabold text-zinc-950 truncate">
                            {txn.title || (isCredit ? t("Trip Payout") : t("Bank Transfer"))}
                          </p>
                          <span className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold shrink-0 ${statusBadge}`}>
                            {txn.status === "pending"
                              ? t("Processing")
                              : txn.status === "failed"
                              ? t("Failed")
                              : t("Settled")}
                          </span>
                        </div>
                        <p className="font-mono text-[11px] text-zinc-500 mt-0.5 truncate tabular-nums">
                          {txn.date
                            ? new Date(txn.date).toLocaleDateString("en-IN", {
                                day: "numeric",
                                month: "short",
                                hour: "2-digit",
                                minute: "2-digit",
                              })
                            : t("Recent")}
                          {txn.utr ? ` · UTR ${txn.utr}` : ""}
                        </p>
                      </div>
                    </div>

                    <span
                      className={`font-mono tabular-nums text-xs font-extrabold shrink-0 ${
                        isCredit ? "text-emerald-700" : "text-zinc-950"
                      }`}
                    >
                      {isCredit ? "+" : "-"}₹{Number(txn.amount || 0).toFixed(2)}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* STATEMENT MODAL (Period Totals + Export CSV) */}
      {isStatementOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs p-0 sm:p-4 animate-in fade-in duration-200">
          <div className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl border border-zinc-200 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-100">
              <div>
                <h3 className="text-base font-extrabold text-zinc-950">{t("Payout Statement")}</h3>
                <p className="text-[11px] text-zinc-500 font-medium">
                  {filteredTransactions.length} {t("Transactions")} · {bankName} •••• {bankLast4}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsStatementOpen(false)}
                className="p-1.5 text-zinc-500 hover:text-zinc-900 rounded-full hover:bg-zinc-100 cursor-pointer"
                aria-label={t("Close")}
              >
                <X className="size-5" />
              </button>
            </div>

            <div className="bg-[#F8F9FA] rounded-2xl p-4 space-y-2.5 text-xs border border-zinc-200/80">
              <div className="flex justify-between">
                <span className="text-zinc-600">{t("Total Credits (Filtered)")}</span>
                <span className="font-mono font-extrabold text-emerald-700">+₹{filteredTotalCredit.toFixed(2)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-600">{t("Total Bank Payouts & Debits")}</span>
                <span className="font-mono font-extrabold text-zinc-950">-₹{filteredTotalDebit.toFixed(2)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-600">{t("Platform Commission (0%)")}</span>
                <span className="font-mono font-extrabold text-emerald-700">₹0.00</span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-600">{t("COD Cash in Hand")}</span>
                <span className="font-mono font-extrabold text-amber-700">₹{floatingCashData.floatingCash.toFixed(2)}</span>
              </div>
              <div className="border-t border-zinc-200 pt-2.5 flex justify-between font-extrabold text-zinc-950 text-sm">
                <span>{t("Withdrawable Balance")}</span>
                <span className="font-mono text-emerald-700">₹{availableBalance.toFixed(2)}</span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={handleDownloadStatement}
                className="h-11 rounded-2xl bg-zinc-950 hover:bg-zinc-800 text-white font-extrabold text-xs flex items-center justify-center gap-1.5 active:scale-95 transition-all cursor-pointer"
              >
                <Download className="size-3.5" />
                <span>{t("Export CSV")}</span>
              </button>
              <button
                type="button"
                onClick={() => setIsStatementOpen(false)}
                className="h-11 rounded-2xl border border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-900 font-extrabold text-xs active:scale-95 transition-all cursor-pointer"
              >
                {t("Close")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* VIEW RATE CARD MODAL */}
      {isRateCardOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs p-0 sm:p-4 animate-in fade-in duration-200">
          <div className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl border border-zinc-200 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-100">
              <div className="flex items-center gap-2.5">
                <div className="size-9 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center border border-amber-200">
                  <IndianRupee className="size-4" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-zinc-950">{t("Captain Rate Card")}</h3>
                  <p className="text-[11px] text-zinc-500 font-medium">{t("Kasganj Service Zone · Zero Commission")}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsRateCardOpen(false)}
                className="p-1.5 text-zinc-500 hover:text-zinc-900 rounded-full hover:bg-zinc-100 cursor-pointer"
                aria-label={t("Close")}
              >
                <X className="size-5" />
              </button>
            </div>

            <div className="bg-zinc-50 rounded-2xl p-4 space-y-3 text-xs border border-zinc-200/80 divide-y divide-zinc-200/60">
              <div className="flex items-center justify-between pt-1">
                <span className="text-zinc-600 font-medium">{t("Base Fare (First 1.5 km)")}</span>
                <span className="font-mono font-extrabold text-zinc-950 text-sm">₹35.00</span>
              </div>
              <div className="flex items-center justify-between pt-2.5">
                <span className="text-zinc-600 font-medium">{t("Per Kilometer Rate")}</span>
                <span className="font-mono font-extrabold text-zinc-950 text-sm">{t("₹12.00 / km")}</span>
              </div>
              <div className="flex items-center justify-between pt-2.5">
                <span className="text-zinc-600 font-medium">{t("Night Surge (10 PM - 6 AM)")}</span>
                <span className="font-extrabold text-amber-700 text-sm">{t("1.25x Multiplier")}</span>
              </div>
              <div className="flex items-center justify-between pt-2.5">
                <span className="text-zinc-600 font-medium">{t("Rain / High Demand Surge")}</span>
                <span className="font-extrabold text-emerald-700 text-sm">{t("+₹20 Bonus")}</span>
              </div>
              <div className="flex items-center justify-between pt-2.5">
                <span className="text-zinc-600 font-medium">{t("QuickPress Commission")}</span>
                <span className="font-extrabold text-emerald-600 text-sm">{t("0% (100% Rider Share)")}</span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setIsRateCardOpen(false)}
              className="w-full h-11 rounded-2xl bg-zinc-950 hover:bg-zinc-800 text-white font-extrabold text-xs active:scale-95 transition-all cursor-pointer"
            >
              {t("Got it")}
            </button>
          </div>
        </div>
      )}

      {/* HELP & SUPPORT MODAL */}
      {isHelpOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs p-0 sm:p-4 animate-in fade-in duration-200">
          <div className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl border border-zinc-200 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-100">
              <div className="flex items-center gap-2">
                <div className="size-9 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center border border-emerald-200">
                  <Headphones className="size-5" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-zinc-950">{t("Captain Support Desk")}</h3>
                  <p className="text-[11px] text-zinc-500 font-medium">{t("24x7 Priority Assistance for QuickPress Captains")}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsHelpOpen(false)}
                className="p-1.5 text-zinc-500 hover:text-zinc-900 rounded-full hover:bg-zinc-100 cursor-pointer"
                aria-label={t("Close")}
              >
                <X className="size-5" />
              </button>
            </div>

            <div className="space-y-2.5">
              <a
                href="tel:1800-QUICKPRESS"
                className="w-full flex items-center justify-between p-3.5 rounded-2xl bg-zinc-50 hover:bg-zinc-100 border border-zinc-200/80 transition-all text-left"
              >
                <div className="flex items-center gap-3">
                  <PhoneCall className="size-5 text-emerald-600" />
                  <div>
                    <p className="text-xs font-extrabold text-zinc-900">{t("Call Toll-Free Helpline")}</p>
                    <p className="text-[10px] text-zinc-500 font-medium">{t("Direct line to Fleet Support Executive")}</p>
                  </div>
                </div>
                <ChevronRight className="size-4 text-zinc-400" />
              </a>

              <button
                type="button"
                onClick={() => {
                  setIsHelpOpen(false);
                  navigate({ to: "/help", search: { tab: "ticket", category: "payment" } as any });
                }}
                className="w-full flex items-center justify-between p-3.5 rounded-2xl bg-zinc-50 hover:bg-zinc-100 border border-zinc-200/80 transition-all text-left cursor-pointer"
              >
                <div className="flex items-center gap-3">
                  <ShieldCheck className="size-5 text-blue-600" />
                  <div>
                    <p className="text-xs font-extrabold text-zinc-900">{t("Raise Payout Support Ticket")}</p>
                    <p className="text-[10px] text-zinc-500 font-medium">{t("Chat live with finance desk")}</p>
                  </div>
                </div>
                <ChevronRight className="size-4 text-zinc-400" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => setIsHelpOpen(false)}
              className="w-full h-11 rounded-2xl bg-zinc-950 hover:bg-zinc-800 text-white font-extrabold text-xs active:scale-95 transition-all cursor-pointer"
            >
              {t("Close Help")}
            </button>
          </div>
        </div>
      )}

      {/* BOTTOM NAVIGATION */}
      <RiderBottomNav active="wallet" />

      {/* FULL TRIP DETAIL MODAL */}
      {selectedTripForDetail && (
        <div className="fixed inset-0 z-50 bg-white overflow-y-auto">
          <CaptainTripDetailView
            trip={selectedTripForDetail}
            onBack={() => setSelectedTripForDetail(null)}
          />
        </div>
      )}

      {/* FUND ADD & COD REMITTANCE MODAL */}
      <RiderFundAddModal
        isOpen={isFundAddOpen}
        onClose={() => setIsFundAddOpen(false)}
        onSuccess={() => loadData(true)}
        floatingCash={floatingCashData.floatingCash}
        maxCodLimit={floatingCashData.maxCodLimit}
      />

      {/* WITHDRAWAL TO REGISTERED BANK MODAL */}
      <RiderWithdrawModal
        isOpen={isWithdrawOpen}
        onClose={() => setIsWithdrawOpen(false)}
        onSuccess={() => loadData(true)}
        availableBalance={availableBalance}
      />

      {/* OFFICIAL TRANSACTION RECEIPT MODAL */}
      {selectedReceipt && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs p-0 sm:p-4 animate-in fade-in duration-200">
          <div className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl border border-zinc-200 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-100">
              <div className="flex items-center gap-2.5">
                <div className="size-9 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center border border-emerald-200">
                  {selectedReceipt.status === "pending" ? <Clock className="size-4" /> : <CheckCircle2 className="size-4" />}
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-zinc-950">{t("Official Payment Receipt")}</h3>
                  <p className="text-[10px] text-zinc-500 font-medium">{t("QuickPress Financial Ledger Record")}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedReceipt(null)}
                className="p-1.5 text-zinc-500 hover:text-zinc-900 rounded-full hover:bg-zinc-100 cursor-pointer"
                aria-label={t("Close")}
              >
                <X className="size-5" />
              </button>
            </div>

            <div className="text-center py-2 space-y-1">
              <p className="text-xs font-bold text-zinc-500 uppercase tracking-wider">
                {selectedReceipt.title || t("Transaction")}
              </p>
              <h2 className="font-mono tabular-nums text-3xl font-extrabold text-zinc-950">
                ₹{Number(selectedReceipt.amount || 0).toFixed(2)}
              </h2>
              <span
                className={`inline-block text-[11px] font-bold px-2.5 py-0.5 rounded-full border mt-1 ${
                  selectedReceipt.status === "pending"
                    ? "bg-amber-50 text-amber-800 border-amber-200"
                    : "bg-emerald-50 text-emerald-800 border-emerald-200"
                }`}
              >
                {selectedReceipt.status === "pending" ? t("Processing") : t("Settled & Reconciled ✓")}
              </span>
            </div>

            <div className="bg-zinc-50 rounded-2xl p-3.5 space-y-2 text-xs border border-zinc-200/80 divide-y divide-zinc-200/60">
              <div className="flex items-center justify-between pt-1">
                <span className="text-zinc-500">{t("Transaction Ref / UTR")}</span>
                <span className="font-mono font-bold text-zinc-900">
                  {selectedReceipt.utr || selectedReceipt.id}
                </span>
              </div>
              <div className="flex items-center justify-between pt-2">
                <span className="text-zinc-500">{t("Date & Timestamp")}</span>
                <span className="font-bold text-zinc-900">
                  {new Date(selectedReceipt.date).toLocaleString("en-IN", {
                    dateStyle: "medium",
                    timeStyle: "short",
                  })}
                </span>
              </div>
              <div className="flex items-center justify-between pt-2">
                <span className="text-zinc-500">{t("Channel / Method")}</span>
                <span className="font-bold text-zinc-900">
                  {selectedReceipt.method || t("Direct Bank Transfer (IMPS/NEFT)")}
                </span>
              </div>
              <div className="flex items-center justify-between pt-2">
                <span className="text-zinc-500">{t("Fee / Deductions")}</span>
                <span className="font-bold text-emerald-700">{t("₹0.00 (Zero Fee)")}</span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setSelectedReceipt(null)}
              className="w-full h-11 rounded-2xl bg-zinc-950 hover:bg-zinc-800 text-white font-extrabold text-xs active:scale-95 transition-all cursor-pointer"
            >
              {t("Close Receipt")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

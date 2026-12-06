import { useNavigate } from "@tanstack/react-router";
import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  Banknote,
  Clock3,
  Download,
  FileText,
  Landmark,
  Loader2,
  Wallet as WalletIcon,
} from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { Toaster } from "@/shared/ui/sonner";

import { PartnerLayout } from "../components/layout/PartnerLayout";
import { PartnerCardsSkeleton } from "../components/PartnerSkeletons";
import { SectionHeading, StatCard } from "../components/PartnerPrimitives";
import { usePartnerResource } from "../hooks/use-partner-resource";
import { partnerRoutes } from "../navigation/partner-routes";
import {
  fetchPartnerWallet,
  fetchPartnerWalletTransactions,
  withdrawToBank,
} from "@/api/partner/partner-wallet-api";
import { useLanguage } from "../lib/i18n";

export function WalletScreen() {
  const { t, formatLocaleNumber } = useLanguage();
  const navigate = useNavigate();
  const walletState = usePartnerResource(fetchPartnerWallet);
  const txnState = usePartnerResource(fetchPartnerWalletTransactions);
  const wallet = walletState.data;
  const transactions = txnState.data;
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  const handleWithdraw = async () => {
    if (!wallet || busyRef.current || busy) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const result = await withdrawToBank(wallet.availableBalance);
      walletState.setData({ ...wallet, availableBalance: result.wallet.balance });
      toast.success(t("Withdrawal requested — credited within 24 hours", "Withdrawal requested — credited within 24 hours"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("Withdrawal failed", "Withdrawal failed"));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  return (
    <PartnerLayout
      activeTab="earnings"
      title={t("Store Wallet", "Store Wallet")}
      subtitle={t("Manage live wallet balance, settlement transactions and withdrawal ledger", "Manage live wallet balance, settlement transactions and withdrawal ledger")}
    >
      <div className="min-h-full bg-[#FAFAFA] pb-20">
        {/* Sticky Clean Wallet Header */}
        <header className="sticky top-0 md:top-14 z-30 border-b border-zinc-200/80 bg-white/95 backdrop-blur-md">
          <div className="app-header-safe mx-auto flex max-w-7xl items-center gap-3 px-4 pb-3 md:px-8 md:pt-3.5">
            <button
              type="button"
              onClick={() => navigate({ to: partnerRoutes.earnings })}
              aria-label={t("Back to earnings", "Back to earnings")}
              className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-zinc-200 bg-white text-zinc-800 hover:bg-zinc-50 active:scale-95 transition-all cursor-pointer md:hidden"
            >
              <ArrowLeft className="size-4" />
            </button>
            <div className="min-w-0">
              <h1 className="text-base font-bold tracking-tight text-zinc-950 truncate">
                {t("Store Wallet", "Store Wallet")}
              </h1>
              <p className="text-[11px] font-medium text-zinc-500 truncate">
                {t("Available balance, settlements & ledger", "Available balance, settlements & ledger")}
              </p>
            </div>
          </div>
        </header>

        <div className="mx-auto w-full max-w-7xl px-4 py-4 md:px-8 md:py-6">
        {!wallet || !transactions ? (
          <PartnerCardsSkeleton />
        ) : (
          <div className="animate-soft-fade space-y-6 pb-12">
            {/* Top Wallet Balance Banner */}
            <div className="grid gap-6 lg:grid-cols-3">
              <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-brand-dark via-zinc-900 to-brand-green p-6 text-white shadow-soft lg:col-span-1">
                <div className="pointer-events-none absolute -right-10 -top-12 size-40 rounded-full bg-primary/25 blur-2xl" />
                <div className="relative flex items-center gap-2 text-white/70">
                  <WalletIcon className="size-4" />
                  <p className="text-xs font-bold uppercase tracking-widest">
                    {t("Available Balance", "Available Balance")}
                  </p>
                </div>
                <p className="relative mt-2 text-3xl font-black tracking-tight text-white md:text-4xl">
                  ₹{formatLocaleNumber(wallet.availableBalance)}
                </p>
                <p className="relative mt-1 text-xs font-semibold text-white/70">
                  ₹{wallet.onHold.toLocaleString("en-IN")} on hold · Bank ••{wallet.bankLast4}
                </p>

                <button
                  type="button"
                  disabled={busy || wallet.availableBalance === 0}
                  onClick={() => void handleWithdraw()}
                  className="relative mt-6 flex w-full items-center justify-center gap-2 rounded-2xl bg-primary py-3.5 text-xs font-black text-white shadow-cta transition-all hover:brightness-105 active:scale-95 disabled:opacity-60 disabled:pointer-events-none disabled:cursor-not-allowed cursor-pointer"
                >
                  {busy ? <Loader2 className="size-4 animate-spin" /> : <Banknote className="size-4" />}
                  Withdraw to Bank
                </button>
              </section>

              <div className="grid grid-cols-2 gap-4 lg:col-span-2">
                <StatCard
                  icon={Landmark}
                  label="Lifetime Earned"
                  value={`₹${(wallet.lifetimeEarned / 1000).toFixed(1)}k`}
                  delay={0}
                />
                <StatCard
                  icon={Clock3}
                  label="Auto Payout"
                  value={wallet.autoPayout ? "On" : "Off"}
                  hint="Daily T+1"
                  tone="primary"
                  delay={45}
                />
              </div>
            </div>

            {/* Quick Action: Monthly Settlement & GST Invoices */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 rounded-3xl border border-zinc-200/80 bg-white p-5 shadow-xs">
              <div className="flex items-center gap-3">
                <div className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-zinc-900 text-white shadow-xs">
                  <FileText className="size-5 text-primary" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-zinc-900">Monthly Settlement Statement & GST Invoices</h3>
                  <p className="text-xs text-zinc-500">
                    Download bank reconciliation statements (PDF/Excel) & monthly GST commission tax invoices.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => navigate({ to: partnerRoutes.earnings })}
                className="flex items-center justify-center gap-2 rounded-2xl bg-zinc-950 px-5 py-3 text-xs font-black text-white hover:bg-zinc-800 active:scale-95 transition-all shadow-xs"
              >
                <Download className="size-4" />
                <span>Download Statements</span>
              </button>
            </div>

            {/* Transactions Ledger */}
            <section className="rounded-3xl border border-border/80 bg-card p-6 shadow-sm">
              <SectionHeading title="Transaction History" />
              <div className="mt-4 divide-y divide-border/60">
                {transactions.map((txn) => {
                  const isCredit = txn.direction === "credit";
                  return (
                    <div
                      key={txn.id}
                      className="flex items-center justify-between py-4 first:pt-0 last:pb-0"
                    >
                      <div className="flex items-center gap-3">
                        <span
                          className={`flex size-9 shrink-0 items-center justify-center rounded-2xl ${
                            isCredit
                              ? "bg-emerald-500/15 text-emerald-600"
                              : "bg-muted text-foreground"
                          }`}
                        >
                          {isCredit ? (
                            <ArrowDownLeft className="size-4" />
                          ) : (
                            <ArrowUpRight className="size-4" />
                          )}
                        </span>
                        <div>
                          <p className="text-xs font-bold text-foreground">{txn.title}</p>
                          <p className="text-[10px] text-muted-foreground">{txn.date}</p>
                        </div>
                      </div>
                      <div className="text-right">
                        <p
                          className={`text-sm font-black ${
                            isCredit ? "text-emerald-600 dark:text-emerald-400" : "text-foreground"
                          }`}
                        >
                          {isCredit ? "+" : "-"}₹{txn.amount.toLocaleString("en-IN")}
                        </p>
                        <span className="text-[10px] font-semibold text-muted-foreground capitalize">
                          {txn.status}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        )}
        </div>
      </div>

      <Toaster />
    </PartnerLayout>
  );
}

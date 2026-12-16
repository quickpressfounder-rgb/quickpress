import { useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  Check,
  Copy,
  Gift,
  RefreshCw,
  Share2,
  Store,
  Wallet,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { Toaster } from "@/shared/ui/sonner";
import {
  claimPartnerReferralReward,
  fetchPartnerReferralHub,
  type PartnerReferralHubResponse,
} from "../api/partner/partner-referral-api";
import { PartnerLayout } from "../components/layout/PartnerLayout";
import { useLanguage } from "../lib/i18n";
import { partnerRoutes } from "../navigation/partner-routes";

export function PartnerReferScreen() {
  const navigate = useNavigate();
  const { t } = useLanguage();

  const [referralHub, setReferralHub] = useState<PartnerReferralHubResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [claiming, setClaiming] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [ledgerFilter, setLedgerFilter] = useState<"all" | "unlocked" | "pending_milestone" | "settled">("all");

  const loadReferralHub = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetchPartnerReferralHub();
      setReferralHub(res);
    } catch (err: any) {
      toast.error(err?.message || t("Failed to load referral program.", "Failed to load referral program."));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void loadReferralHub();
  }, [loadReferralHub]);

  const handleClaimReward = async (rewardId?: string) => {
    try {
      setClaiming(true);
      const res = await claimPartnerReferralReward(rewardId);
      toast.success(res.message || "Referral reward credited to current weekly cycle!");
      await loadReferralHub();
    } catch (err: any) {
      toast.error(err?.message || "Failed to claim referral reward");
    } finally {
      setClaiming(false);
    }
  };

  const handleCopyCode = async () => {
    if (!referralHub?.code) return;
    try {
      await navigator.clipboard.writeText(referralHub.code);
      setCopiedCode(true);
      toast.success(t("Referral code copied!", "Referral code copied!"));
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      toast.error(t("Failed to copy code", "Failed to copy code"));
    }
  };

  const shareUrl =
    referralHub?.shareLink ||
    (referralHub?.code
      ? `https://quickpress.online/partner-register?ref=${referralHub.code}`
      : "https://quickpress.online/partner-register");

  const shareMessage =
    referralHub?.shareMessage ||
    `Register your laundromat on QuickPress with my code ${referralHub?.code || ""} and start receiving orders: ${shareUrl}`;

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      toast.success(t("Invite link copied!", "Invite link copied!"));
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      toast.error(t("Failed to copy link", "Failed to copy link"));
    }
  };

  const handleNativeShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: "Join QuickPress Partner Network",
          text: shareMessage,
          url: shareUrl,
        });
        return;
      } catch (err: any) {
        if (err?.name === "AbortError") return;
      }
    }
    await handleCopyCode();
  };

  const rewardAmountPerStore = referralHub?.activeRule?.referrerReward ?? 500;
  const targetOrders = referralHub?.activeRule?.targetOrdersCount ?? 10;

  const filteredLedger = useMemo(() => {
    const items = referralHub?.ledger ?? [];
    if (ledgerFilter === "all") return items;
    if (ledgerFilter === "settled") {
      return items.filter((item) => item.status === "claimed_to_cycle" || item.status === "settled");
    }
    return items.filter((item) => item.status === ledgerFilter);
  }, [referralHub?.ledger, ledgerFilter]);

  return (
    <PartnerLayout
      activeTab="profile"
      title={t("Refer & Earn", "Refer & Earn")}
      subtitle={t("Partner Referral Program", "Partner Referral Program")}
    >
      <div className="min-h-full bg-[#F6F7F9] pb-24 md:pb-12 text-zinc-950">
        {/* Sticky Clean Header */}
        <header className="sticky top-0 md:top-14 z-30 border-b border-zinc-200/80 bg-white/95 backdrop-blur-md app-header-safe">
          <div className="mx-auto flex h-14 max-w-4xl items-center justify-between gap-3 px-4 sm:px-6">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => {
                  if (window.history.length > 1) {
                    window.history.back();
                  } else {
                    navigate({ to: partnerRoutes.profile });
                  }
                }}
                aria-label="Go back"
                className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-zinc-200 bg-[#F6F7F9] text-zinc-900 hover:bg-zinc-100 active:scale-95 transition-all cursor-pointer"
              >
                <ArrowLeft className="size-4" />
              </button>
              <div className="min-w-0">
                <h1 className="text-[15px] sm:text-base font-extrabold tracking-tight text-zinc-950 truncate">
                  {t("Refer & Earn", "Refer & Earn")}
                </h1>
                <p className="text-[11px] font-semibold text-zinc-500 truncate">
                  {referralHub?.activeRule?.city || "All Cities"} · Earn ₹{rewardAmountPerStore} per verified store
                </p>
              </div>
            </div>

            <span className="shrink-0 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-[11px] font-extrabold text-emerald-700 tabular-nums">
              Earned ₹{(referralHub?.totalClaimedBalance ?? 0).toLocaleString("en-IN")}
            </span>
          </div>
        </header>

        <div className="mx-auto w-full max-w-4xl px-4 py-4 sm:px-6 sm:py-6 space-y-4">
          {/* 1. Hero Program & Claimable Balance Card */}
          <section className="rounded-[22px] border border-zinc-200/90 bg-white p-4 sm:p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[10.5px] font-bold text-emerald-700">
                  <Gift className="size-3" />
                  <span>Partner Referral</span>
                </span>
                <h2 className="mt-2 text-base sm:text-lg font-extrabold tracking-tight text-zinc-950">
                  {referralHub?.activeRule?.headline || `Refer a Partner & Earn ₹${rewardAmountPerStore}`}
                </h2>
                <p className="mt-1 text-xs text-zinc-500 font-medium leading-relaxed">
                  {referralHub?.activeRule?.subheadline ||
                    "Disbursed directly into your weekly bank settlement cycle."}
                </p>
              </div>
              <button
                type="button"
                onClick={loadReferralHub}
                disabled={loading}
                aria-label="Refresh referral stats"
                className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-zinc-200 bg-[#F6F7F9] text-zinc-600 hover:text-zinc-950 cursor-pointer"
              >
                <RefreshCw className={`size-4 ${loading ? "animate-spin text-[#0055FF]" : ""}`} />
              </button>
            </div>

            {/* Clean KPI Strip */}
            <div className="grid grid-cols-3 divide-x divide-zinc-100 rounded-2xl border border-zinc-200/80 bg-[#F6F7F9] py-3 text-center">
              <div className="px-2">
                <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">Referred</p>
                <p className="mt-0.5 text-base font-extrabold text-zinc-950 tabular-nums">
                  {referralHub?.totalReferred ?? 0}
                </p>
              </div>
              <div className="px-2">
                <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">In Progress</p>
                <p className="mt-0.5 text-base font-extrabold text-zinc-950 tabular-nums">
                  {referralHub?.pendingMilestoneCount ?? 0}
                </p>
              </div>
              <div className="px-2">
                <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">Claimed</p>
                <p className="mt-0.5 text-base font-extrabold text-emerald-700 tabular-nums">
                  ₹{(referralHub?.totalClaimedBalance ?? 0).toLocaleString("en-IN")}
                </p>
              </div>
            </div>

            {/* Highlighted Claimable Balance Strip (Clean Daylight Surface) */}
            {referralHub && referralHub.claimableBalance > 0 && (
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/80 p-4 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-[10.5px] font-bold uppercase tracking-wider text-emerald-700">
                      Ready to Transfer
                    </p>
                    <p className="text-2xl font-black text-emerald-950 tabular-nums">
                      ₹{referralHub.claimableBalance.toLocaleString("en-IN")}
                    </p>
                  </div>
                  <span className="rounded-full bg-white border border-emerald-200 px-3 py-1 text-xs font-bold text-emerald-700 tabular-nums">
                    {referralHub.unlockedMilestoneCount} Unlocked
                  </span>
                </div>
                <p className="text-xs text-emerald-900 font-medium">
                  Order milestone completed! Transfer this bonus straight into your weekly bank payout cycle.
                </p>
                <button
                  type="button"
                  disabled={claiming}
                  onClick={() => handleClaimReward()}
                  className="w-full flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 py-2.5 text-xs font-bold text-white active:scale-[0.985] transition-all cursor-pointer disabled:opacity-60"
                >
                  <Wallet className="size-4" />
                  <span>{claiming ? "Transferring to Cycle..." : "Claim to Weekly Settlement Cycle"}</span>
                </button>
              </div>
            )}
          </section>

          {/* 2. Code & Share Kit Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
            <section className="rounded-[20px] border border-zinc-200/90 bg-white p-4 sm:p-5 space-y-3.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-zinc-500">
                  Your Store Referral Code
                </h3>
                <span className="text-[11px] font-semibold text-zinc-400">Share with store owners</span>
              </div>

              <div className="flex items-center gap-2">
                <div className="flex-1 rounded-xl border border-zinc-200 bg-[#F6F7F9] px-3.5 py-2.5 font-mono text-sm font-black text-zinc-950 text-center tracking-wider select-all">
                  {referralHub?.code || "Loading..."}
                </div>
                <button
                  type="button"
                  onClick={handleCopyCode}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3.5 py-2.5 text-xs font-bold text-zinc-800 hover:bg-zinc-50 active:scale-95 transition cursor-pointer"
                >
                  {copiedCode ? <Check className="size-4 text-emerald-600" /> : <Copy className="size-4" />}
                  <span>{copiedCode ? "Copied" : "Copy"}</span>
                </button>
              </div>

              <div className="rounded-xl border border-zinc-200/80 bg-[#F6F7F9] px-3 py-2 flex items-center justify-between gap-2">
                <span className="truncate text-[11px] font-medium text-zinc-600 select-all">{shareUrl}</span>
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="shrink-0 rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-[11px] font-bold text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                >
                  {copiedLink ? "Copied" : "Copy Link"}
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <a
                  href={`https://api.whatsapp.com/send?text=${encodeURIComponent(shareMessage)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 py-2.5 text-xs font-bold text-white active:scale-[0.985] transition"
                >
                  <Share2 className="size-3.5" />
                  <span>WhatsApp</span>
                </a>
                <button
                  type="button"
                  onClick={handleNativeShare}
                  className="flex items-center justify-center gap-2 rounded-xl bg-[#0055FF] hover:bg-[#0044CC] py-2.5 text-xs font-bold text-white active:scale-[0.985] transition cursor-pointer"
                >
                  <Share2 className="size-3.5" />
                  <span>Share Invite</span>
                </button>
              </div>
            </section>

            {/* How It Works Guide */}
            <section className="rounded-[20px] border border-zinc-200/90 bg-white p-4 sm:p-5 space-y-3.5">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-zinc-500">
                How Partner Referral Works
              </h3>
              <div className="space-y-3 text-xs text-zinc-600">
                <div className="flex items-start gap-3">
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-lg bg-[#0055FF]/10 text-[11px] font-extrabold text-[#0055FF]">
                    1
                  </span>
                  <div>
                    <p className="font-bold text-zinc-950">Share Your Store Code</p>
                    <p className="text-[11.5px] text-zinc-500 mt-0.5">
                      Send your invite link or code to fellow laundromat or dry-clean owners.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-lg bg-[#0055FF]/10 text-[11px] font-extrabold text-[#0055FF]">
                    2
                  </span>
                  <div>
                    <p className="font-bold text-zinc-950">Store Goes Live</p>
                    <p className="text-[11.5px] text-zinc-500 mt-0.5">
                      They complete KYC verification and activate their outlet on QuickPress.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-[11px] font-extrabold text-emerald-700">
                    3
                  </span>
                  <div>
                    <p className="font-bold text-zinc-950">Earn ₹{rewardAmountPerStore} Bonus</p>
                    <p className="text-[11.5px] text-zinc-500 mt-0.5">
                      Once they complete {targetOrders} orders, claim ₹{rewardAmountPerStore} straight into your weekly payout.
                    </p>
                  </div>
                </div>
              </div>
            </section>
          </div>

          {/* 3. Referred Laundromats Ledger */}
          <section className="rounded-[22px] border border-zinc-200/90 bg-white p-4 sm:p-5 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-extrabold text-zinc-950">
                  Referred Laundromats ({referralHub?.ledger?.length ?? 0})
                </h3>
                <p className="text-[11px] text-zinc-500 font-medium">
                  Track store onboarding and milestone order completions live
                </p>
              </div>

              {(referralHub?.ledger?.length ?? 0) > 0 && (
                <div className="flex flex-nowrap items-center gap-1.5 overflow-x-auto no-scrollbar">
                  {(
                    [
                      { id: "all", label: "All" },
                      { id: "unlocked", label: "Unlocked" },
                      { id: "pending_milestone", label: "In Progress" },
                      { id: "settled", label: "Claimed / Settled" },
                    ] as const
                  ).map((pill) => (
                    <button
                      key={pill.id}
                      type="button"
                      onClick={() => setLedgerFilter(pill.id)}
                      className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1 text-[11px] border transition-colors cursor-pointer ${
                        ledgerFilter === pill.id
                          ? "bg-[#0055FF] text-white border-[#0055FF] font-bold"
                          : "bg-[#F6F7F9] text-zinc-600 border-zinc-200 font-semibold hover:text-zinc-950"
                      }`}
                    >
                      {pill.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {loading ? (
              <div className="py-10 text-center text-xs text-zinc-500 font-semibold">
                <RefreshCw className="size-5 animate-spin mx-auto mb-2 text-[#0055FF]" />
                Loading referral progress...
              </div>
            ) : filteredLedger.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-zinc-200 bg-[#F6F7F9] p-8 text-center">
                <Store className="mx-auto size-8 text-zinc-400 mb-2" />
                <p className="text-xs font-extrabold text-zinc-900">
                  {referralHub?.ledger?.length ? "No referred stores match this filter" : "No referred stores yet"}
                </p>
                <p className="text-[11.5px] text-zinc-500 mt-1 max-w-sm mx-auto">
                  Share your code with any laundry or dry-clean owner. When they complete {targetOrders} orders, you earn ₹{rewardAmountPerStore}!
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {filteredLedger.map((item) => {
                  const pct = Math.min(100, Math.round((item.completedOrders / (item.targetOrders || 1)) * 100));

                  return (
                    <div
                      key={item.id}
                      className="rounded-2xl border border-zinc-200/90 bg-[#F6F7F9]/60 p-3.5 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-extrabold text-zinc-950 truncate">{item.refereeName}</p>
                          <p className="text-[11px] text-zinc-500 truncate">{item.city || "All Cities"}</p>
                        </div>
                        <span className="shrink-0 text-xs font-black text-emerald-700 tabular-nums">
                          ₹{item.rewardAmount}
                        </span>
                      </div>

                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[11px] font-semibold text-zinc-600 tabular-nums">
                          <span>
                            {item.completedOrders} of {item.targetOrders} orders completed
                          </span>
                          <span>{pct}%</span>
                        </div>
                        <div className="w-full bg-zinc-200/80 h-1.5 rounded-full overflow-hidden">
                          <div
                            className={`h-full transition-all ${pct === 100 ? "bg-emerald-600" : "bg-[#0055FF]"}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>

                      <div className="flex items-center justify-between pt-1">
                        {item.status === "unlocked" ? (
                          <button
                            type="button"
                            disabled={claiming}
                            onClick={() => handleClaimReward(item.id)}
                            className="rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3 py-1.5 text-[11px] font-bold text-white cursor-pointer disabled:opacity-60"
                          >
                            Claim ₹{item.rewardAmount}
                          </button>
                        ) : item.status === "claimed_to_cycle" ? (
                          <span className="rounded-full bg-[#F4F7FF] border border-[#DBE4FF] px-2.5 py-0.5 text-[10.5px] font-bold text-[#0055FF]">
                            Added to Weekly Bank Cycle
                          </span>
                        ) : item.status === "settled" ? (
                          <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[10.5px] font-bold text-emerald-700">
                            Settled in Bank
                          </span>
                        ) : (
                          <span className="text-[10.5px] font-semibold text-zinc-500 tabular-nums">
                            In Progress ({item.completedOrders}/{item.targetOrders})
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>

      <Toaster />
    </PartnerLayout>
  );
}


import { useNavigate } from "@tanstack/react-router";
import {
  AlertTriangle,
  Clock3,
  Copy,
  Loader2,
  LogOut,
  Mail,
  MessageCircle,
  Phone,
  RefreshCw,
  Send,
  ShieldAlert,
  Sparkles,
  Store,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { Toaster } from "@/shared/ui/sonner";
import {
  clearRestrictionNotice,
  readRestrictionNotice,
  saveRestrictionNotice,
  type AccountRestrictionInfo,
} from "@/api/core/account-restriction";
import { apiGetJson, apiPostJson } from "@/api/core/transport";
import { usePartnerContext } from "../context/PartnerContext";
import { partnerRoutes } from "../navigation/partner-routes";
import { formatPartnerId } from "../lib/format-ids";
import { useLanguage } from "../lib/i18n";

export function PartnerSuspendedScreen() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const { session, signIn, signOut } = usePartnerContext();

  const [restrictionNotice, setRestrictionNotice] = useState<AccountRestrictionInfo | null>(() =>
    readRestrictionNotice("partner"),
  );
  const [loading, setLoading] = useState(true);
  const [profileData, setProfileData] = useState<{
    status?: string;
    businessName?: string;
    suspensionReason?: string;
    blockReason?: string;
    statusReason?: string;
    suspendedAt?: string;
    appealStatus?: string;
    appealDetails?: string;
    appealSubmittedAt?: string;
  } | null>(null);

  const [appealText, setAppealText] = useState("");
  const [submittingAppeal, setSubmittingAppeal] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const partnerId = useMemo(() => {
    const raw = restrictionNotice?.entityId || session?.partnerId || "";
    return raw ? formatPartnerId(raw) : restrictionNotice?.phone || session?.phone || "Partner Store";
  }, [restrictionNotice, session]);

  const fetchSuspensionDetails = async (silent = false) => {
    if (!silent) setRefreshing(true);
    try {
      const latestNotice = readRestrictionNotice("partner");
      if (latestNotice) setRestrictionNotice(latestNotice);

      if (session?.token) {
        const restrRes = await apiGetJson<{
          ok?: boolean;
          restricted?: boolean;
          accountStatus?: string;
        } & Partial<AccountRestrictionInfo>>("/api/auth/restriction-status").catch(() => null);

        if (restrRes && restrRes.restricted === false) {
          clearRestrictionNotice("partner");
          if (session) {
            signIn({ ...session, isVerified: true, status: "active" });
          }
          toast.success(
            t(
              "Your Partner Store is now ACTIVE! Redirecting to Dashboard...",
              "Your Partner Store is now ACTIVE! Redirecting to Dashboard..."
            )
          );
          setTimeout(() => navigate({ to: partnerRoutes.dashboard, replace: true }), 500);
          return;
        }
        if (restrRes && restrRes.restricted) {
          const mergedNotice: AccountRestrictionInfo = {
            ...(latestNotice || {
              accountStatus: "suspended",
              role: "partner",
              reason: "",
              message: "",
            }),
            ...(restrRes as AccountRestrictionInfo),
          };
          saveRestrictionNotice("partner", mergedNotice);
          setRestrictionNotice(mergedNotice);
        }

        const res = await apiGetJson<{
          status?: string;
          businessName?: string;
          suspensionReason?: string;
          blockReason?: string;
          statusReason?: string;
          suspendedAt?: string;
          appealStatus?: string;
          appealDetails?: string;
          appealSubmittedAt?: string;
        }>("/api/partner/profile").catch(() => null);

        if (res) {
          setProfileData(res);
          if (res.status === "active" || res.status === "approved") {
            clearRestrictionNotice("partner");
            if (session) {
              signIn({ ...session, isVerified: true, status: "active" });
            }
            toast.success(
              t(
                "Your Partner Store is now ACTIVE! Redirecting to Dashboard...",
                "Your Partner Store is now ACTIVE! Redirecting to Dashboard..."
              )
            );
            setTimeout(() => navigate({ to: partnerRoutes.dashboard, replace: true }), 500);
          }
        }
      } else if (latestNotice?.phone) {
        const regCheck = await apiGetJson<{
          ok?: boolean;
          restricted?: boolean;
          status?: string;
          restriction?: AccountRestrictionInfo | null;
        }>(`/api/partner/auth/check-registered?phone=${encodeURIComponent(latestNotice.phone)}`, {
          anonymous: true,
        }).catch(() => null);
        if (regCheck && regCheck.restricted === false && regCheck.status === "active") {
          clearRestrictionNotice("partner");
          toast.success("Your store has been reactivated! Please sign in again.");
          navigate({ to: partnerRoutes.auth, replace: true });
          return;
        }
        if (regCheck?.restriction) {
          saveRestrictionNotice("partner", regCheck.restriction);
          setRestrictionNotice(regCheck.restriction);
        }
      }
    } catch {
      // Fallback gracefully
    } finally {
      setLoading(false);
      if (!silent) setRefreshing(false);
    }
  };

  useEffect(() => {
    void fetchSuspensionDetails(true);
    const interval = setInterval(() => {
      void fetchSuspensionDetails(true);
    }, 8000);
    return () => clearInterval(interval);
  }, []);

  const handleAppealSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!appealText.trim()) {
      toast.error(
        t(
          "Please provide an explanation for your store appeal.",
          "Please provide an explanation for your store appeal."
        )
      );
      return;
    }
    setSubmittingAppeal(true);
    try {
      if (session?.token) {
        await apiPostJson("/api/partner/appeal", { reason: appealText });
      } else {
        await apiPostJson(
          "/api/auth/restriction-appeal",
          {
            role: "partner",
            reason: appealText.trim(),
            phone: restrictionNotice?.phone || "",
            email: restrictionNotice?.email || "",
          },
          { anonymous: true },
        );
      }
      if (restrictionNotice) {
        const nextNotice = {
          ...restrictionNotice,
          appealStatus: "pending",
          appealSubmittedAt: new Date().toISOString(),
        };
        saveRestrictionNotice("partner", nextNotice);
        setRestrictionNotice(nextNotice);
      }
      setProfileData((prev) => ({ ...(prev || {}), appealStatus: "pending", appealDetails: appealText.trim() }));
      toast.success(
        t(
          "Store appeal submitted successfully! Trust & Safety team has been notified.",
          "Store appeal submitted successfully! Trust & Safety team has been notified."
        )
      );
      setAppealText("");
      await fetchSuspensionDetails(true);
    } catch (err: any) {
      toast.error(
        err.message ||
        t(
          "Failed to submit appeal. Please try again.",
          "Failed to submit appeal. Please try again."
        )
      );
    } finally {
      setSubmittingAppeal(false);
    }
  };

  const handleCopyId = () => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      navigator.clipboard.writeText(partnerId);
      toast.success(
        t("Partner ID copied to clipboard!", "Partner ID copied to clipboard!")
      );
    }
  };

  const isBlocked =
    restrictionNotice?.accountStatus === "blocked" ||
    String(profileData?.status || session?.status || "").toLowerCase() === "blocked";

  const displayReason =
    restrictionNotice?.reason ||
    profileData?.blockReason ||
    profileData?.suspensionReason ||
    profileData?.statusReason ||
    t(
      "Store under review due to SLA guidelines breach or compliance standards check.",
      "Store under review due to SLA guidelines breach or compliance standards check."
    );

  const supportPhone = restrictionNotice?.supportPhone || "+91 9258730561";
  const supportEmail = restrictionNotice?.supportEmail || "official.quickpress@gmail.com";
  const handleWhatsApp = () => {
    if (restrictionNotice?.supportWhatsapp) {
      window.open(restrictionNotice.supportWhatsapp, "_blank");
      return;
    }
    const text = encodeURIComponent(
      `Hello QuickPress Trust & Safety Team, my Partner Store ID is: ${partnerId}. My store is ${isBlocked ? "blocked" : "suspended"} and I would like assistance regarding my appeal.`
    );
    window.open(`https://wa.me/919258730561?text=${text}`, "_blank");
  };

  const handleLogout = () => {
    clearRestrictionNotice("partner");
    signOut();
    navigate({ to: partnerRoutes.auth, replace: true });
  };

  const isAppealPending =
    profileData?.appealStatus === "pending" || restrictionNotice?.appealStatus === "pending";

  return (
    <main className="relative min-h-screen overflow-x-hidden bg-slate-900 text-slate-100 select-none">
      <Toaster position="top-center" richColors />

      {/* Red ambient warning background glow */}
      <div className="pointer-events-none absolute -top-40 left-1/2 size-[32rem] -translate-x-1/2 rounded-full bg-rose-600/15 blur-3xl" />

      <div className="relative mx-auto flex min-h-screen w-full max-w-md flex-col justify-between px-5 pb-10 pt-10 lg:max-w-2xl">
        <div>
          {/* Top Warning Shield */}
          <div className="animate-slide-up text-center">
            <span className="relative mx-auto flex size-24 items-center justify-center rounded-3xl bg-rose-500/20 text-rose-500 shadow-xl border border-rose-500/30 ring-8 ring-rose-500/10">
              <ShieldAlert className="size-12 stroke-[2.2]" />
            </span>

            <span className="mt-5 inline-flex items-center gap-1.5 rounded-full bg-rose-500/20 px-3.5 py-1 text-[11px] font-black uppercase tracking-wider text-rose-400 border border-rose-500/30">
              <AlertTriangle className="size-3.5" />
              {isBlocked
                ? t("Partner Store Permanently Blocked", "Partner Store Permanently Blocked")
                : t("Partner Store Suspended", "Partner Store Suspended")}
            </span>

            <h1 className="mt-3 text-2xl font-black tracking-tight text-white sm:text-3xl">
              {isBlocked
                ? t("Store Account Permanently Blocked", "Store Account Permanently Blocked")
                : t("Store Operations Suspended", "Store Operations Suspended")}
            </h1>
            <p className="mt-2 text-xs font-medium leading-relaxed text-slate-400 max-w-sm mx-auto">
              {isBlocked
                ? t(
                    "Your store account, sign-in, and payouts have been permanently blocked by Operations Trust & Safety. You cannot log in until unblocked by Admin.",
                    "Your store account, sign-in, and payouts have been permanently blocked by Operations Trust & Safety. You cannot log in until unblocked by Admin."
                  )
                : t(
                    "Your store ordering, public catalog visibility, sign-in, and payout disbursements have been temporarily halted by Operations Trust & Safety.",
                    "Your store ordering, public catalog visibility, sign-in, and payout disbursements have been temporarily halted by Operations Trust & Safety."
                  )}
            </p>
          </div>

          {/* Store Info & Suspension Reason Card */}
          <div className="mt-6 overflow-hidden rounded-3xl border border-slate-800 bg-slate-950/80 p-5 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <p className="text-[10px] font-black uppercase tracking-wider text-slate-500">
                  {t("Store Name & Partner ID", "Store Name & Partner ID")}
                </p>
                <p className="mt-0.5 font-mono text-base font-black text-white tracking-wide">
                  {profileData?.businessName || session?.businessName || restrictionNotice?.name || partnerId}
                </p>
                {(restrictionNotice?.phone || session?.phone) ? (
                  <p className="mt-0.5 text-[11px] font-mono text-slate-400">
                    {restrictionNotice?.phone || session?.phone}
                  </p>
                ) : null}
              </div>
              <button
                type="button"
                onClick={handleCopyId}
                className="flex items-center gap-1 rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-bold text-slate-300 hover:text-white hover:bg-slate-700 active:scale-95 transition-all"
              >
                <Copy className="size-3.5" />
                <span>{t("Copy", "Copy")}</span>
              </button>
            </div>

            <div className="mt-4 space-y-2">
              <p className="text-[10px] font-black uppercase tracking-wider text-rose-400">
                {isBlocked ? t("Reason for Block", "Reason for Block") : t("Reason for Suspension", "Reason for Suspension")}
              </p>
              <div className="rounded-2xl border border-rose-900/50 bg-rose-950/30 p-3.5 text-xs font-semibold text-rose-200 leading-snug">
                {loading && !displayReason ? "Loading details..." : displayReason}
              </div>
            </div>

            <div className="mt-4 flex items-center justify-between border-t border-slate-800/80 pt-3 text-[11px] text-slate-400 font-medium">
              <span>{t("Current Status", "Current Status")}</span>
              <span className="font-bold text-rose-400 uppercase tracking-wider">
                {isBlocked ? t("Store Permanently Blocked", "Store Permanently Blocked") : t("Store Inactive & Locked", "Store Inactive & Locked")}
              </span>
            </div>
          </div>

          {/* Appeal Section */}
          <div className="mt-5 rounded-3xl border border-slate-800 bg-slate-950/80 p-5 shadow-xl">
            {isAppealPending ? (
              <div className="text-center py-2">
                <span className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-amber-500/20 text-amber-400 border border-amber-500/30">
                  <Clock3 className="size-6" />
                </span>
                <h3 className="mt-3 text-base font-black text-white">
                  {t(
                    "Store Appeal Under Review ⏳",
                    "Store Appeal Under Review ⏳"
                  )}
                </h3>
                <p className="mt-1.5 text-xs font-medium text-slate-400 leading-relaxed max-w-md mx-auto">
                  {t(
                    "Your store appeal has been recorded and submitted to the Trust & Safety committee. We review appeals within 24 hours. Your store will remain inactive until reviewed and approved.",
                    "Your store appeal has been recorded and submitted to the Trust & Safety committee. We review appeals within 24 hours. Your store will remain inactive until reviewed and approved."
                  )}
                </p>

                {profileData?.appealDetails && (
                  <div className="mt-3.5 rounded-2xl border border-slate-800 bg-slate-900/80 p-3 text-left">
                    <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                      {t(
                        "Your Submitted Explanation:",
                        "Your Submitted Explanation:"
                      )}
                    </p>
                    <p className="mt-1 text-xs text-slate-200 italic font-normal">
                      &quot;{profileData.appealDetails}&quot;
                    </p>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => void fetchSuspensionDetails(false)}
                  disabled={refreshing}
                  className="mt-4 inline-flex items-center justify-center gap-2 rounded-2xl border border-slate-700 bg-slate-800 px-4 py-2.5 text-xs font-black text-white shadow-sm hover:bg-slate-700 active:scale-95 transition-all"
                >
                  <RefreshCw className={`size-3.5 ${refreshing ? "animate-spin" : ""}`} />
                  <span>
                    {refreshing
                      ? t("Checking...", "Checking...")
                      : t("Refresh Status", "Refresh Status")}
                  </span>
                </button>
              </div>
            ) : (
              <form onSubmit={handleAppealSubmit}>
                <div className="flex items-center gap-2">
                  <span className="flex size-7 items-center justify-center rounded-xl bg-amber-500/20 text-amber-400">
                    <Sparkles className="size-4" />
                  </span>
                  <h3 className="text-sm font-black text-white">
                    {t(
                      "Submit Appeal to Operations Team",
                      "Submit Appeal to Operations Team"
                    )}
                  </h3>
                </div>
                <p className="mt-1 text-xs text-slate-400">
                  {t(
                    "If you believe this suspension is in error or you have resolved the SLA / store issue, submit an explanation below for reconsideration.",
                    "If you believe this suspension is in error or you have resolved the SLA / store issue, submit an explanation below for reconsideration."
                  )}
                </p>

                <textarea
                  rows={3}
                  value={appealText}
                  onChange={(e) => setAppealText(e.target.value)}
                  placeholder={t(
                    "Explain your situation clearly (e.g. why SLA delay occurred or corrective actions taken)...",
                    "Explain your situation clearly (e.g. why SLA delay occurred or corrective actions taken)..."
                  )}
                  className="mt-3 w-full rounded-2xl border border-slate-700 bg-slate-900 p-3.5 text-xs text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-hidden"
                />

                <button
                  type="submit"
                  disabled={submittingAppeal || !appealText.trim()}
                  className="mt-3 flex w-full items-center justify-center gap-2 rounded-2xl bg-amber-400 py-3 text-xs font-black text-slate-950 shadow-lg shadow-amber-400/20 hover:bg-amber-300 active:scale-[0.98] disabled:opacity-50 transition-all"
                >
                  {submittingAppeal ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Send className="size-4" />
                  )}
                  <span>
                    {t(
                      "Submit Store Appeal for Review",
                      "Submit Store Appeal for Review"
                    )}
                  </span>
                </button>
              </form>
            )}
          </div>
        </div>

        {/* 24/7 Help & Support Actions */}
        <div className="mt-8 space-y-3">
          <p className="text-center text-[10px] font-black uppercase tracking-widest text-slate-500">
            {t("Need Immediate Help?", "Need Immediate Help?")}
          </p>

          <div className="space-y-2.5">
            {!isBlocked && session?.token ? (
              <button
                type="button"
                onClick={() => navigate({ to: partnerRoutes.registration, search: { resubmit: true } })}
                className="flex w-full items-center justify-center gap-2 rounded-2xl border border-amber-400/40 bg-amber-400/10 px-4 py-3.5 text-xs font-black text-amber-300 hover:bg-amber-400/20 active:scale-[0.98] transition-all shadow-md"
              >
                <Store className="size-4" />
                <span>
                  {t(
                    "Update Store Details & Re-Submit Documents / पुनः सुधारें",
                    "Update Store Details & Re-Submit Documents / पुनः सुधारें"
                  )}
                </span>
              </button>
            ) : null}

            <div className="grid grid-cols-3 gap-2">
              {/* WhatsApp */}
              <button
                type="button"
                onClick={handleWhatsApp}
                className="flex items-center justify-center gap-1.5 rounded-2xl bg-emerald-600 px-2.5 py-3 text-xs font-black text-white shadow-md hover:bg-emerald-700 active:scale-[0.98] transition-all"
              >
                <MessageCircle className="size-4" />
                <span>{t("WhatsApp", "WhatsApp")}</span>
              </button>

              {/* Helpline */}
              <a
                href={`tel:${supportPhone.replace(/\s+/g, "")}`}
                className="flex items-center justify-center gap-1.5 rounded-2xl border border-slate-700 bg-slate-800 px-2.5 py-3 text-xs font-black text-slate-200 hover:bg-slate-700 active:scale-[0.98] transition-all"
              >
                <Phone className="size-4" />
                <span>{t("Call Help", "Call Help")}</span>
              </a>

              {/* Email Support */}
              <a
                href={`mailto:${supportEmail}?subject=${encodeURIComponent(`Partner Store ${partnerId} Restriction Help`)}`}
                className="flex items-center justify-center gap-1.5 rounded-2xl border border-slate-700 bg-slate-800 px-2.5 py-3 text-xs font-black text-slate-200 hover:bg-slate-700 active:scale-[0.98] transition-all"
              >
                <Mail className="size-4" />
                <span>{t("Email", "Email")}</span>
              </a>
            </div>
          </div>

          {/* Logout Action */}
          <div className="pt-2 text-center">
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-500 hover:text-rose-400 transition-colors"
            >
              <LogOut className="size-3.5" />
              <span>
                {t("Log Out & Switch Account", "Log Out & Switch Account")}
              </span>
            </button>
          </div>
        </div>
      </div>
    </main>
  );
}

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
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import {
  clearRestrictionNotice,
  readRestrictionNotice,
  saveRestrictionNotice,
  type AccountRestrictionInfo,
} from "@/api/core/account-restriction";
import { apiGetJson, apiPostJson } from "@/api/core/transport";
import { useRiderContext } from "../context/RiderContext";
import { formatCaptainId } from "../lib/format-ids";
import { useLanguage } from "../lib/i18n";

export function RiderSuspendedScreen() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const { session, signIn, signOut } = useRiderContext();

  const [restrictionNotice, setRestrictionNotice] = useState<AccountRestrictionInfo | null>(() =>
    readRestrictionNotice("rider"),
  );
  const [profileData, setProfileData] = useState<{
    status?: string;
    fullName?: string;
    name?: string;
    suspensionReason?: string;
    rejectionReason?: string;
    appealStatus?: string;
    appealDetails?: string;
    appealSubmittedAt?: string;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [appealText, setAppealText] = useState("");
  const [submittingAppeal, setSubmittingAppeal] = useState(false);

  const captainId = useMemo(() => {
    const raw = restrictionNotice?.entityId || session?.riderId || "";
    return raw ? formatCaptainId(raw) : restrictionNotice?.phone || session?.phone || "Captain Account";
  }, [restrictionNotice, session]);

  const fetchStatus = async (silent = false) => {
    if (!silent) setRefreshing(true);
    try {
      const latest = readRestrictionNotice("rider");
      if (latest) setRestrictionNotice(latest);

      if (session?.token) {
        const restrRes = await apiGetJson<{
          ok?: boolean;
          restricted?: boolean;
          accountStatus?: string;
        } & Partial<AccountRestrictionInfo>>("/api/auth/restriction-status").catch(() => null);

        if (restrRes && restrRes.restricted === false) {
          clearRestrictionNotice("rider");
          signIn({
            ...session,
            isSuspended: false,
            isVerified: true,
            status: "active",
          });
          toast.success(
            t("Your Captain ID is now ACTIVE! Redirecting...", "Your Captain ID is now ACTIVE! Redirecting...")
          );
          setTimeout(() => navigate({ to: "/dashboard", replace: true }), 500);
          return;
        }
        if (restrRes && restrRes.restricted) {
          const merged: AccountRestrictionInfo = {
            ...(latest || {
              accountStatus: "suspended",
              role: "rider",
              reason: "",
              message: "",
            }),
            ...(restrRes as AccountRestrictionInfo),
          };
          saveRestrictionNotice("rider", merged);
          setRestrictionNotice(merged);
        }

        const profRes = await apiGetJson<{
          status?: string;
          fullName?: string;
          name?: string;
          suspensionReason?: string;
          rejectionReason?: string;
          appealStatus?: string;
          appealDetails?: string;
          appealSubmittedAt?: string;
        }>("/api/rider/profile").catch(() => null);
        if (profRes) {
          setProfileData(profRes);
          if (profRes.status === "active" || profRes.status === "approved") {
            clearRestrictionNotice("rider");
            signIn({
              ...session,
              isSuspended: false,
              isVerified: true,
              status: "active",
            });
            toast.success("Your Captain ID has been reactivated!");
            setTimeout(() => navigate({ to: "/dashboard", replace: true }), 500);
          }
        }
      } else if (latest?.phone) {
        const regCheck = await apiGetJson<{
          ok?: boolean;
          restricted?: boolean;
          status?: string;
          restriction?: AccountRestrictionInfo | null;
        }>(`/api/rider/auth/check-registered?phone=${encodeURIComponent(latest.phone)}`, {
          anonymous: true,
        }).catch(() => null);

        if (regCheck && regCheck.restricted === false && regCheck.status !== "suspended" && regCheck.status !== "blocked") {
          clearRestrictionNotice("rider");
          toast.success("Your Captain ID is now active! Please verify OTP to continue.");
          navigate({ to: "/auth", replace: true });
          return;
        }
        if (regCheck?.restriction) {
          saveRestrictionNotice("rider", regCheck.restriction);
          setRestrictionNotice(regCheck.restriction);
        }
      }
    } catch {
      /* ignore transient */
    } finally {
      setLoading(false);
      if (!silent) setRefreshing(false);
    }
  };

  useEffect(() => {
    void fetchStatus(true);
    const timer = setInterval(() => void fetchStatus(true), 8000);
    return () => clearInterval(timer);
  }, []);

  const handleSubmitAppeal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (appealText.trim().length < 5 || submittingAppeal) return;
    setSubmittingAppeal(true);
    try {
      if (session?.token) {
        await apiPostJson("/api/rider/appeal", { reason: appealText.trim() });
      } else {
        await apiPostJson(
          "/api/auth/restriction-appeal",
          {
            role: "rider",
            reason: appealText.trim(),
            phone: restrictionNotice?.phone || "",
            email: restrictionNotice?.email || "",
          },
          { anonymous: true },
        );
      }
      if (restrictionNotice) {
        const nextNotice: AccountRestrictionInfo = {
          ...restrictionNotice,
          appealStatus: "pending",
          appealSubmittedAt: new Date().toISOString(),
        };
        saveRestrictionNotice("rider", nextNotice);
        setRestrictionNotice(nextNotice);
      }
      setProfileData((prev) => ({
        ...(prev || {}),
        appealStatus: "pending",
        appealDetails: appealText.trim(),
      }));
      setAppealText("");
      toast.success("Captain appeal submitted to Operations Trust & Safety.");
    } catch (err: any) {
      toast.error(err?.message || "Failed to submit appeal. Please contact Support.");
    } finally {
      setSubmittingAppeal(false);
    }
  };

  const handleCopyId = () => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      navigator.clipboard.writeText(captainId);
      toast.success("Captain ID copied to clipboard!");
    }
  };

  const handleLogout = () => {
    clearRestrictionNotice("rider");
    signOut();
    navigate({ to: "/auth", replace: true });
  };

  const isBlocked =
    restrictionNotice?.accountStatus === "blocked" ||
    String(profileData?.status || session?.status || "").toLowerCase() === "blocked";

  const displayReason =
    restrictionNotice?.reason ||
    profileData?.suspensionReason ||
    profileData?.rejectionReason ||
    t(
      "Your Captain account is restricted by Fleet Operations. Please contact Support.",
      "Your Captain account is restricted by Fleet Operations. Please contact Support.",
    );

  const supportPhone = restrictionNotice?.supportPhone || "+91 9258730561";
  const supportEmail = restrictionNotice?.supportEmail || "official.quickpress@gmail.com";
  const whatsappUrl =
    restrictionNotice?.supportWhatsapp ||
    `https://wa.me/919258730561?text=${encodeURIComponent(
      `Hello QuickPress Fleet Support, my Captain ID is ${captainId}. Status: ${isBlocked ? "Blocked" : "Suspended"}. Reason: ${displayReason}`,
    )}`;
  const isAppealPending =
    profileData?.appealStatus === "pending" || restrictionNotice?.appealStatus === "pending";

  return (
    <main className="min-h-dvh bg-[#F9FAFC] px-4 py-8 text-[#0C0C0C] select-none">
      <div className="mx-auto flex w-full max-w-md flex-col justify-between gap-5">
        {/* Status Header Card */}
        <section className="rounded-3xl border border-[#DDE5ED] bg-white p-6 shadow-xs">
          <div className="flex flex-col items-center text-center">
            <span
              className={`flex size-16 items-center justify-center rounded-2xl border ${
                isBlocked
                  ? "border-rose-200 bg-rose-50 text-rose-600"
                  : "border-amber-200 bg-amber-50 text-amber-600"
              }`}
            >
              <ShieldAlert className="size-8 stroke-[2.2]" />
            </span>

            <span
              className={`mt-4 inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-bold uppercase tracking-wider ${
                isBlocked
                  ? "border-rose-200 bg-rose-50 text-rose-700"
                  : "border-amber-200 bg-amber-50 text-amber-700"
              }`}
            >
              <AlertTriangle className="size-3.5" />
              {isBlocked ? "Captain ID Permanently Blocked" : "Captain ID Temporarily Suspended"}
            </span>

            <h1 className="mt-3 text-2xl font-black tracking-tight text-[#0C0C0C]">
              {isBlocked ? "Account Blocked" : "Delivery Access Suspended"}
            </h1>
            <p className="mt-1.5 text-xs text-[#52606D] leading-relaxed">
              {isBlocked
                ? "Duty dispatch, COD wallet, payouts, and phone login are disabled for this Captain ID until unblocked by Admin."
                : "Your Captain duty status, incoming trip dispatch, and login are paused pending Operations Trust & Safety review."}
            </p>
          </div>

          {/* Captain Identity Box */}
          <div className="mt-5 flex items-center justify-between rounded-2xl border border-[#DDE5ED] bg-[#F9FAFC] p-3.5">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#64748B]">
                Captain Name &amp; ID
              </p>
              <p className="mt-0.5 text-sm font-bold text-[#0C0C0C]">
                {profileData?.fullName || profileData?.name || session?.fullName || restrictionNotice?.name || "QuickPress Captain"}
              </p>
              <p className="text-xs font-mono font-semibold text-[#52606D]">{captainId}</p>
            </div>
            <button
              type="button"
              onClick={handleCopyId}
              className="flex items-center gap-1 rounded-xl border border-[#DDE5ED] bg-white px-2.5 py-1.5 text-[11px] font-bold text-[#0C0C0C] hover:bg-slate-50 cursor-pointer"
            >
              <Copy className="size-3.5" />
              <span>Copy</span>
            </button>
          </div>

          {/* Reason */}
          <div className="mt-4 space-y-1.5">
            <p className="text-[11px] font-bold uppercase tracking-wider text-rose-600">
              {isBlocked ? "Reason for Permanent Block" : "Reason for Suspension"}
            </p>
            <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-3.5 text-xs font-semibold text-rose-950 leading-relaxed">
              {loading && !displayReason ? "Loading details..." : displayReason}
            </div>
          </div>

          <button
            type="button"
            onClick={() => void fetchStatus(false)}
            disabled={refreshing}
            className="mt-4 flex w-full items-center justify-center gap-2 rounded-2xl border border-[#DDE5ED] bg-white py-2.5 text-xs font-bold text-[#0C0C0C] hover:bg-[#F9FAFC] cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`size-3.5 ${refreshing ? "animate-spin" : ""}`} />
            <span>{refreshing ? "Checking Status..." : "Refresh Status"}</span>
          </button>
        </section>

        {/* Appeal Section */}
        <section className="rounded-3xl border border-[#DDE5ED] bg-white p-5 shadow-xs">
          {isAppealPending ? (
            <div className="text-center py-2 space-y-2">
              <span className="mx-auto flex size-11 items-center justify-center rounded-2xl border border-amber-200 bg-amber-50 text-amber-600">
                <Clock3 className="size-6" />
              </span>
              <h2 className="text-sm font-bold text-[#0C0C0C]">Appeal Under Review</h2>
              <p className="text-xs text-[#52606D] leading-relaxed">
                Your appeal has been sent to Fleet Operations. Once approved or unblocked by Admin, this app will unlock automatically.
              </p>
              {profileData?.appealDetails ? (
                <p className="mt-2 rounded-xl border border-[#DDE5ED] bg-[#F9FAFC] p-2.5 text-[11px] italic text-[#475569]">
                  &ldquo;{profileData.appealDetails}&rdquo;
                </p>
              ) : null}
            </div>
          ) : (
            <form onSubmit={handleSubmitAppeal} className="space-y-3">
              <div>
                <h2 className="text-sm font-bold text-[#0C0C0C]">Submit Appeal to Fleet Support</h2>
                <p className="mt-0.5 text-xs text-[#52606D]">
                  Explain the situation or confirm corrective steps to request account reactivation.
                </p>
              </div>
              <textarea
                rows={3}
                value={appealText}
                onChange={(e) => setAppealText(e.target.value)}
                placeholder="Write your explanation clearly..."
                className="w-full rounded-2xl border border-[#DDE5ED] bg-[#F9FAFC] p-3 text-xs text-[#0C0C0C] placeholder:text-[#94A3B8] focus:border-[#05AC5F] focus:bg-white focus:outline-none"
              />
              <button
                type="submit"
                disabled={submittingAppeal || appealText.trim().length < 5}
                className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#05AC5F] hover:bg-[#048A4C] py-3 text-xs font-bold text-white transition-all cursor-pointer disabled:opacity-50"
              >
                {submittingAppeal ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
                <span>Submit Appeal</span>
              </button>
            </form>
          )}
        </section>

        {/* Help & Logout Actions */}
        <section className="space-y-3">
          <div className="grid grid-cols-3 gap-2">
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noreferrer"
              className="flex flex-col items-center justify-center gap-1 rounded-2xl border border-[#05AC5F]/30 bg-[#05AC5F]/8 px-2 py-3 text-[11px] font-bold text-[#048A4C] hover:bg-[#05AC5F]/15"
            >
              <MessageCircle className="size-4" />
              <span>WhatsApp</span>
            </a>
            <a
              href={`tel:${supportPhone.replace(/\s+/g, "")}`}
              className="flex flex-col items-center justify-center gap-1 rounded-2xl border border-[#DDE5ED] bg-white px-2 py-3 text-[11px] font-bold text-[#0C0C0C] hover:bg-[#F9FAFC]"
            >
              <Phone className="size-4" />
              <span>Helpline</span>
            </a>
            <a
              href={`mailto:${supportEmail}?subject=${encodeURIComponent(`Captain ${captainId} Account Help`)}`}
              className="flex flex-col items-center justify-center gap-1 rounded-2xl border border-[#DDE5ED] bg-white px-2 py-3 text-[11px] font-bold text-[#0C0C0C] hover:bg-[#F9FAFC]"
            >
              <Mail className="size-4" />
              <span>Email</span>
            </a>
          </div>

          <button
            type="button"
            onClick={handleLogout}
            className="flex w-full items-center justify-center gap-2 rounded-2xl border border-[#DDE5ED] bg-white py-3 text-xs font-bold text-[#52606D] hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 transition-colors cursor-pointer"
          >
            <LogOut className="size-4" />
            <span>Log Out &amp; Sign In with Another Number</span>
          </button>
        </section>
      </div>
    </main>
  );
}


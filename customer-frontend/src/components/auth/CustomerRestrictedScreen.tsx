import { useNavigate } from "@tanstack/react-router";
import {
  AlertTriangle,
  CheckCircle2,
  Clock3,
  Loader2,
  LogOut,
  Mail,
  MessageCircle,
  Phone,
  RefreshCw,
  Send,
  ShieldAlert,
} from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import {
  clearRestrictionNotice,
  readRestrictionNotice,
  saveRestrictionNotice,
  type AccountRestrictionInfo,
} from "@/api/core/account-restriction";
import { logout } from "@/api/core/auth-service";
import { readSession } from "@/api/core/session-store";
import { apiGetJson, apiPostJson } from "@/api/core/transport";

export function CustomerRestrictedScreen() {
  const navigate = useNavigate();
  const [notice, setNotice] = useState<AccountRestrictionInfo | null>(() =>
    readRestrictionNotice("customer"),
  );
  const [checking, setChecking] = useState(false);
  const [appealText, setAppealText] = useState("");
  const [submittingAppeal, setSubmittingAppeal] = useState(false);
  const [submittedTicket, setSubmittedTicket] = useState<string | null>(null);

  const checkAccountStatus = async (silent = false) => {
    if (!silent) setChecking(true);
    try {
      const sess = readSession("customer");
      if (sess?.token) {
        const res = await apiGetJson<{
          ok?: boolean;
          restricted?: boolean;
          accountStatus?: string;
        } & Partial<AccountRestrictionInfo>>("/api/auth/restriction-status");
        if (res && res.restricted === false) {
          clearRestrictionNotice("customer");
          toast.success("Your QuickPress account has been reactivated.");
          void navigate({ to: "/home", replace: true });
          return;
        }
        if (res && res.restricted) {
          const nextInfo: AccountRestrictionInfo = {
            ...(notice || {
              accountStatus: "suspended",
              role: "customer",
              reason: "",
              message: "",
            }),
            ...(res as AccountRestrictionInfo),
          };
          saveRestrictionNotice("customer", nextInfo);
          setNotice(nextInfo);
          if (!silent) toast.info("Account is still restricted by Trust & Safety.");
          return;
        }
      } else if (notice?.phone) {
        // Re-check via anonymous send-otp probe? Better: only notify user that login check requires OTP
        if (!silent) {
          toast.info("Once Support reactivates your account, click Sign In With Another / Try Login.");
        }
      }
    } catch (err: any) {
      if (err?.restriction) {
        saveRestrictionNotice("customer", err.restriction);
        setNotice(err.restriction);
      }
      if (!silent) toast.info("Account review is still in progress.");
    } finally {
      if (!silent) setChecking(false);
    }
  };

  useEffect(() => {
    const current = readRestrictionNotice("customer");
    if (current) setNotice(current);
    void checkAccountStatus(true);
  }, []);

  const handleSubmitAppeal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!appealText.trim() || submittingAppeal) return;
    setSubmittingAppeal(true);
    try {
      const res = await apiPostJson<{
        ok: boolean;
        ticketId?: string;
        appealStatus?: string;
        appealSubmittedAt?: string;
        message?: string;
      }>(
        "/api/auth/restriction-appeal",
        {
          role: "customer",
          reason: appealText.trim(),
          phone: notice?.phone || readSession("customer")?.account?.phone || "",
          email: notice?.email || readSession("customer")?.account?.email || "",
        },
        { anonymous: !readSession("customer")?.token },
      );
      if (res?.ticketId) setSubmittedTicket(res.ticketId);
      if (notice) {
        const updated: AccountRestrictionInfo = {
          ...notice,
          appealStatus: res?.appealStatus || "pending",
          appealSubmittedAt: res?.appealSubmittedAt || new Date().toISOString(),
        };
        saveRestrictionNotice("customer", updated);
        setNotice(updated);
      }
      setAppealText("");
      toast.success(res?.message || "Support appeal submitted successfully.");
    } catch (err: any) {
      toast.error(err?.message || "Could not submit appeal right now. Please contact Support via WhatsApp or Phone.");
    } finally {
      setSubmittingAppeal(false);
    }
  };

  const handleLogout = async () => {
    try {
      await logout("customer");
    } catch {
      /* ignore */
    }
    clearRestrictionNotice("customer");
    void navigate({ to: "/login", replace: true });
  };

  const isBlocked = notice?.accountStatus === "blocked";
  const supportPhone = notice?.supportPhone || "+91 9258730561";
  const supportEmail = notice?.supportEmail || "official.quickpress@gmail.com";
  const supportWhatsapp =
    notice?.supportWhatsapp ||
    `https://wa.me/919258730561?text=${encodeURIComponent("Hello QuickPress Support, my customer account is restricted and I need help.")}`;
  const isAppealPending = notice?.appealStatus === "pending" || Boolean(submittedTicket);

  return (
    <main className="min-h-dvh bg-[#F9FAFC] px-4 py-8 text-[#0C0C0C]">
      <div className="mx-auto flex w-full max-w-md flex-col justify-between gap-6">
        {/* Status Header Card */}
        <section className="rounded-3xl border border-[#DDE5ED] bg-white p-6 shadow-xs">
          <div className="flex flex-col items-center text-center">
            <div
              className={`flex size-16 items-center justify-center rounded-2xl border ${
                isBlocked
                  ? "border-rose-200 bg-rose-50 text-rose-600"
                  : "border-amber-200 bg-amber-50 text-amber-600"
              }`}
            >
              <ShieldAlert className="size-8 stroke-[2.1]" />
            </div>

            <span
              className={`mt-4 inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-bold uppercase tracking-wider ${
                isBlocked
                  ? "border-rose-200 bg-rose-50 text-rose-700"
                  : "border-amber-200 bg-amber-50 text-amber-700"
              }`}
            >
              <AlertTriangle className="size-3.5" />
              {isBlocked ? "Account Permanently Blocked" : "Account Temporarily Suspended"}
            </span>

            <h1 className="mt-3 text-2xl font-bold tracking-tight text-[#0C0C0C]">
              {isBlocked ? "Access Restricted" : "Your Account Is Suspended"}
            </h1>
            <p className="mt-1.5 text-sm text-[#52606D] leading-relaxed">
              {isBlocked
                ? "Orders, wallet usage, and sign-in are disabled for this mobile number and email until Support clears this block."
                : "Your QuickPress customer account has been placed under review. Sign-in and bookings are paused until Trust & Safety reactivates your account."}
            </p>
          </div>

          {/* Account Identity */}
          <div className="mt-5 rounded-2xl border border-[#E5E9F0] bg-[#F9FAFC] p-4 space-y-2 text-xs">
            {notice?.name ? (
              <div className="flex items-center justify-between">
                <span className="text-[#64748B] font-medium">Account Name</span>
                <span className="font-semibold text-[#0C0C0C]">{notice.name}</span>
              </div>
            ) : null}
            {notice?.phone ? (
              <div className="flex items-center justify-between">
                <span className="text-[#64748B] font-medium">Registered Mobile</span>
                <span className="font-mono font-semibold text-[#0C0C0C]">{notice.phone}</span>
              </div>
            ) : null}
            {notice?.email ? (
              <div className="flex items-center justify-between">
                <span className="text-[#64748B] font-medium">Registered Email</span>
                <span className="font-medium text-[#0C0C0C] truncate max-w-[210px]">{notice.email}</span>
              </div>
            ) : null}
            {notice?.restrictedAt ? (
              <div className="flex items-center justify-between">
                <span className="text-[#64748B] font-medium">Restricted On</span>
                <span className="font-mono text-[#475569]">{notice.restrictedAt.slice(0, 10)}</span>
              </div>
            ) : null}
          </div>

          {/* Official Reason */}
          <div className="mt-4 space-y-1.5">
            <p className="text-[11px] font-bold uppercase tracking-wider text-rose-600">
              Official Notice / Reason
            </p>
            <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-3.5 text-sm font-medium text-rose-950 leading-relaxed">
              {notice?.reason ||
                "This account was restricted due to a Trust & Safety review. Please contact QuickPress Support below."}
            </div>
          </div>

          <button
            type="button"
            onClick={() => void checkAccountStatus(false)}
            disabled={checking}
            className="mt-4 flex w-full items-center justify-center gap-2 rounded-2xl border border-[#DDE5ED] bg-white py-2.5 text-xs font-bold text-[#0C0C0C] hover:bg-[#F9FAFC] active:scale-[0.99] transition-all cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`size-3.5 ${checking ? "animate-spin" : ""}`} />
            <span>{checking ? "Checking Status..." : "Refresh Status"}</span>
          </button>
        </section>

        {/* Appeal / Help Ticket Box */}
        <section className="rounded-3xl border border-[#DDE5ED] bg-white p-5 shadow-xs">
          {isAppealPending ? (
            <div className="text-center py-2 space-y-2">
              <span className="mx-auto flex size-11 items-center justify-center rounded-2xl border border-[#05AC5F]/30 bg-[#05AC5F]/10 text-[#048A4C]">
                {submittedTicket ? <CheckCircle2 className="size-6" /> : <Clock3 className="size-6" />}
              </span>
              <h2 className="text-sm font-bold text-[#0C0C0C]">
                {submittedTicket
                  ? `Support Request Recorded (${submittedTicket})`
                  : "Review Request In Progress"}
              </h2>
              <p className="text-xs text-[#52606D] leading-relaxed">
                Our Customer Care &amp; Trust team has received your request. Once Admin approves or unblocks your account, you will regain full access immediately.
              </p>
            </div>
          ) : (
            <form onSubmit={handleSubmitAppeal} className="space-y-3">
              <div>
                <h2 className="text-sm font-bold text-[#0C0C0C]">Request Account Review / Help</h2>
                <p className="mt-0.5 text-xs text-[#52606D]">
                  Explain why your account should be reactivated. This creates a direct ticket with QuickPress Support.
                </p>
              </div>
              <textarea
                rows={3}
                value={appealText}
                onChange={(e) => setAppealText(e.target.value)}
                placeholder="Write a brief message for our support team..."
                className="w-full rounded-2xl border border-[#DDE5ED] bg-[#F9FAFC] p-3 text-xs text-[#0C0C0C] placeholder:text-[#94A3B8] focus:border-[#05AC5F] focus:bg-white focus:outline-none"
              />
              <button
                type="submit"
                disabled={submittingAppeal || appealText.trim().length < 5}
                className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#05AC5F] hover:bg-[#048A4C] py-3 text-xs font-bold text-white transition-all cursor-pointer disabled:opacity-50"
              >
                {submittingAppeal ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
                <span>Submit Appeal to Support</span>
              </button>
            </form>
          )}
        </section>

        {/* Direct Help Channels & Logout */}
        <section className="space-y-3">
          <div className="grid grid-cols-3 gap-2">
            <a
              href={supportWhatsapp}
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
              <span>Call Support</span>
            </a>
            <a
              href={`mailto:${supportEmail}?subject=${encodeURIComponent("Account Restriction Help")}`}
              className="flex flex-col items-center justify-center gap-1 rounded-2xl border border-[#DDE5ED] bg-white px-2 py-3 text-[11px] font-bold text-[#0C0C0C] hover:bg-[#F9FAFC]"
            >
              <Mail className="size-4" />
              <span>Email Care</span>
            </a>
          </div>

          <button
            type="button"
            onClick={() => void handleLogout()}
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


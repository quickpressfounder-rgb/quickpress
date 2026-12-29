import { useState } from "react";
import { AlertTriangle, LogOut, RefreshCw, ShieldCheck } from "lucide-react";
import { clearSession } from "@/api/core/session-store";

export function ZeroTrustAccessScreen({
  status,
  message,
  verifiedEmail,
  onRetry,
}: {
  status?: number | null;
  message?: string;
  verifiedEmail?: string | null;
  onRetry?: (devEmail?: string) => void | Promise<void>;
}) {
  const [devEmail, setDevEmail] = useState("");
  const [retrying, setRetrying] = useState(false);

  const isLocalHost =
    typeof window !== "undefined" &&
    (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1");

  const isDenied = status === 403 || String(message || "").toLowerCase().includes("access denied");

  const handleSwitchCloudflareAccount = () => {
    clearSession("admin");
    try {
      localStorage.removeItem("admin_session");
      localStorage.removeItem("quickpress.last_staff_email");
      sessionStorage.clear();
    } catch {
      /* ignore */
    }
    if (isLocalHost) {
      window.location.assign("/");
      return;
    }
    window.location.assign("/cdn-cgi/access/logout");
  };

  const handleRetry = async () => {
    setRetrying(true);
    try {
      clearSession("admin");
      if (onRetry) {
        await onRetry(devEmail.trim() || undefined);
      } else {
        window.location.reload();
      }
    } finally {
      setRetrying(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#fafafa] px-4 py-10 text-[#171717]">
      <div className="w-full max-w-md rounded-2xl border border-[#e5e5e5] bg-white p-8 shadow-sm text-center">
        <div
          className={`mx-auto mb-4 flex size-12 items-center justify-center rounded-xl border ${
            isDenied
              ? "border-red-200 bg-red-50 text-[#eb4137]"
              : "border-[#286cf0]/20 bg-[#286cf0]/10 text-[#286cf0]"
          }`}
        >
          {isDenied ? <AlertTriangle className="size-6" /> : <ShieldCheck className="size-6" />}
        </div>

        <h1 className="text-lg font-bold tracking-tight text-[#171717]">
          {isDenied ? "Staff Access Restricted" : "Cloudflare Zero Trust Required"}
        </h1>

        {verifiedEmail ? (
          <div className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-[#e5e5e5] bg-[#fafafa] px-3 py-1 text-xs font-medium text-[#171717]">
            <span>Cloudflare Identity:</span>
            <span className="font-mono font-semibold text-[#286cf0]">{verifiedEmail}</span>
          </div>
        ) : null}

        <p className="mt-3 text-xs leading-relaxed text-[#717680] break-words">
          {message ||
            (isDenied
              ? "Your Cloudflare Zero Trust email is not enrolled or active in the QuickPress Staff Directory. Contact your Super Admin to grant access."
              : "Sign in through Cloudflare Zero Trust on ops.withquickpress.com using your authorized staff email OTP.")}
        </p>

        {import.meta.env.DEV && isLocalHost ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleRetry();
            }}
            className="mt-5 rounded-xl border border-[#e5e5e5] bg-[#fafafa] p-3 text-left space-y-2"
          >
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#717680]">
              Local Dev CF Identity Header
            </label>
            <input
              type="email"
              value={devEmail}
              onChange={(e) => setDevEmail(e.target.value)}
              placeholder="staff@withquickpress.com"
              className="h-8 w-full rounded-lg border border-[#d5d7da] bg-white px-2.5 text-xs text-[#171717]"
            />
          </form>
        ) : null}

        <div className="mt-6 flex flex-col gap-2.5">
          <button
            type="button"
            onClick={handleSwitchCloudflareAccount}
            className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-[#286cf0] px-4 text-xs font-semibold text-white hover:bg-[#1f56c0] transition-colors cursor-pointer"
          >
            <LogOut className="size-4" />
            <span>
              {isLocalHost
                ? "Reset Local Session"
                : "Switch / Re-verify Cloudflare Account"}
            </span>
          </button>

          <button
            type="button"
            disabled={retrying}
            onClick={() => void handleRetry()}
            className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-[#d5d7da] bg-white px-4 text-xs font-semibold text-[#171717] hover:bg-[#fafafa] transition-colors cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`size-3.5 ${retrying ? "animate-spin" : ""}`} />
            <span>{retrying ? "Checking Access..." : "Retry Access Check"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}


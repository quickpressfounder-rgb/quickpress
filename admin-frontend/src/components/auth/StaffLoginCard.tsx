import { useState } from "react";
import {
  adminEmailPasswordLogin,
  adminLoginWithGoogle,
  fetchMyAdminAccount,
  sendStaffEmailOtp,
  verifyAdminTwoFactor,
  verifyStaffEmailOtpCode,
} from "@/api/auth";
import { readSession } from "@/api/core/session-store";
import { getDefaultRouteForAccount } from "@/lib/rbac";

export function StaffLoginCard({
  defaultMessage = "Sign in with your enrolled QuickPress staff email to open your role console.",
  redirectTo,
}: {
  defaultMessage?: string;
  redirectTo?: string;
}) {
  const [authMode, setAuthMode] = useState<"otp" | "password">("otp");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [otp, setOtp] = useState("");
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [otpSentTo, setOtpSentTo] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [infoMessage, setInfoMessage] = useState("");

  const finishLogin = async () => {
    const account = await fetchMyAdminAccount().catch(() => readSession("admin")?.account || null);
    const defaultTarget = getDefaultRouteForAccount(account);
    const cleanRedirect =
      redirectTo &&
      redirectTo.startsWith("/") &&
      redirectTo !== "/auth" &&
      redirectTo !== "/"
        ? redirectTo
        : defaultTarget;
    const target = cleanRedirect && cleanRedirect !== "/auth" ? cleanRedirect : defaultTarget;
    window.location.replace(window.location.origin + target);
  };

  const handleSendEmailOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes("@")) {
      setErrorMessage("Please enter a valid registered staff email.");
      return;
    }
    setLoading(true);
    setErrorMessage("");
    setInfoMessage("");
    try {
      const res = await sendStaffEmailOtp(cleanEmail);
      setOtpSentTo(res.emailMasked || cleanEmail);
      setInfoMessage(res.message || `6-digit code sent to ${res.emailMasked}`);
    } catch (err: any) {
      setErrorMessage(
        err?.message || "Email is not enrolled or active in QuickPress Staff Directory."
      );
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyEmailOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!otp.trim()) {
      setErrorMessage("Enter the 6-digit OTP code from your email.");
      return;
    }
    setLoading(true);
    setErrorMessage("");
    try {
      await verifyStaffEmailOtpCode({
        email: email.trim().toLowerCase(),
        otp: otp.trim(),
      });
      await finishLogin();
    } catch (err: any) {
      setErrorMessage(err?.message || "Invalid or expired OTP code.");
    } finally {
      setLoading(false);
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !password) {
      setErrorMessage("Enter both registered staff email and password.");
      return;
    }
    setLoading(true);
    setErrorMessage("");
    setInfoMessage("");
    try {
      const ch = await adminEmailPasswordLogin({ email: cleanEmail, password });
      setChallengeId(ch.challengeId);
      setInfoMessage(ch.message || `2FA code sent to ${ch.emailMasked}`);
    } catch (err: any) {
      setErrorMessage(
        err?.message || "Invalid credentials or staff account restricted."
      );
    } finally {
      setLoading(false);
    }
  };

  const handleVerify2fa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!challengeId || !otp.trim()) return;
    setLoading(true);
    setErrorMessage("");
    try {
      await verifyAdminTwoFactor({ challengeId, otp: otp.trim() });
      await finishLogin();
    } catch (err: any) {
      setErrorMessage(err?.message || "Invalid 2FA verification code.");
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setLoading(true);
    setErrorMessage("");
    try {
      await adminLoginWithGoogle();
      await finishLogin();
    } catch (err: any) {
      setErrorMessage(
        err?.message ||
          "Google email is not enrolled or active in QuickPress Staff Directory."
      );
    } finally {
      setLoading(false);
    }
  };

  const waitingForCode =
    (authMode === "otp" && Boolean(otpSentTo)) ||
    (authMode === "password" && Boolean(challengeId));

  return (
    <div className="mt-5 text-left space-y-4">
      <div className="grid grid-cols-2 rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-1">
        <button
          type="button"
          onClick={() => {
            setAuthMode("otp");
            setChallengeId(null);
            setOtpSentTo(null);
            setOtp("");
            setErrorMessage("");
            setInfoMessage("");
          }}
          className={`h-8 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
            authMode === "otp"
              ? "bg-[#171717] text-white"
              : "text-[#535862] hover:text-[#171717]"
          }`}
        >
          Email OTP
        </button>
        <button
          type="button"
          onClick={() => {
            setAuthMode("password");
            setChallengeId(null);
            setOtpSentTo(null);
            setOtp("");
            setErrorMessage("");
            setInfoMessage("");
          }}
          className={`h-8 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
            authMode === "password"
              ? "bg-[#171717] text-white"
              : "text-[#535862] hover:text-[#171717]"
          }`}
        >
          Password + 2FA
        </button>
      </div>

      <form
        onSubmit={
          authMode === "otp"
            ? waitingForCode
              ? handleVerifyEmailOtp
              : handleSendEmailOtp
            : waitingForCode
              ? handleVerify2fa
              : handlePasswordSubmit
        }
        className="space-y-3"
      >
        <div>
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#717680] mb-1">
            Registered Staff Email
          </label>
          <input
            type="email"
            required
            disabled={waitingForCode}
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (errorMessage) setErrorMessage("");
            }}
            placeholder="name@withquickpress.com"
            className="w-full h-10 px-3 rounded-lg border border-[#d5d7da] text-xs text-[#171717] bg-white placeholder-[#717680] disabled:bg-[#fafafa] focus:outline-none focus:ring-2 focus:ring-[#286cf0]/20 focus:border-[#286cf0]"
          />
        </div>

        {authMode === "password" && !waitingForCode ? (
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#717680] mb-1">
              Password
            </label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (errorMessage) setErrorMessage("");
              }}
              placeholder="Enter password"
              className="w-full h-10 px-3 rounded-lg border border-[#d5d7da] text-xs text-[#171717] bg-white placeholder-[#717680] focus:outline-none focus:ring-2 focus:ring-[#286cf0]/20 focus:border-[#286cf0]"
            />
          </div>
        ) : null}

        {waitingForCode ? (
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#717680]">
                6-Digit Verification OTP
              </label>
              <button
                type="button"
                onClick={() => {
                  setChallengeId(null);
                  setOtpSentTo(null);
                  setOtp("");
                  setInfoMessage("");
                }}
                className="text-[11px] font-semibold text-[#286cf0] hover:underline cursor-pointer"
              >
                Change Email
              </button>
            </div>
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              required
              autoFocus
              value={otp}
              onChange={(e) => {
                setOtp(e.target.value.replace(/\D/g, "").slice(0, 6));
                if (errorMessage) setErrorMessage("");
              }}
              placeholder="6-digit OTP"
              className="w-full h-10 px-3 rounded-lg border border-[#d5d7da] text-sm font-mono tracking-widest text-[#171717] bg-white focus:outline-none focus:ring-2 focus:ring-[#286cf0]/20 focus:border-[#286cf0]"
            />
          </div>
        ) : null}

        {errorMessage ? (
          <p className="text-xs text-[#eb4137] font-medium bg-red-50 border border-red-200 rounded-lg px-3 py-2">
            {errorMessage}
          </p>
        ) : infoMessage ? (
          <p className="text-xs text-[#048a4c] font-medium bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
            {infoMessage}
          </p>
        ) : defaultMessage ? (
          <p className="text-xs text-[#717680]">{defaultMessage}</p>
        ) : null}

        <button
          type="submit"
          disabled={loading}
          className="w-full h-10 inline-flex items-center justify-center rounded-lg bg-[#286cf0] hover:bg-[#1e58cc] px-4 text-xs font-semibold text-white transition-colors cursor-pointer disabled:opacity-50"
        >
          {loading
            ? "Verifying..."
            : waitingForCode
              ? "Verify & Open My Console"
              : authMode === "otp"
                ? "Send 6-Digit Email OTP"
                : "Continue with Password"}
        </button>
      </form>

      <div className="relative flex items-center py-1">
        <div className="flex-grow border-t border-[#e5e5e5]" />
        <span className="shrink mx-3 text-[11px] font-medium text-[#717680]">
          OR
        </span>
        <div className="flex-grow border-t border-[#e5e5e5]" />
      </div>

      <button
        type="button"
        disabled={loading}
        onClick={handleGoogleSignIn}
        className="w-full h-10 inline-flex items-center justify-center gap-2 rounded-lg border border-[#d5d7da] bg-white hover:bg-[#fafafa] px-4 text-xs font-semibold text-[#171717] transition-colors cursor-pointer disabled:opacity-50"
      >
        Continue with Registered Google Email
      </button>
    </div>
  );
}


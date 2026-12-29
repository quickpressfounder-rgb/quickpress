import { useNavigate } from "@tanstack/react-router";
import {
  AlertCircle,
  ArrowLeft,
  Headphones,
  Loader2,
  Mail,
  MessageSquare,
  Phone,
  ShieldCheck,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { Toaster } from "@/shared/ui/sonner";
import {
  ACCOUNT_RESTRICTED_EVENT,
  readRestrictionNotice,
} from "../api/core/account-restriction";
import { ApiError } from "../api/core/errors";
import { usePartnerContext } from "../context/PartnerContext";
import { useOtpCountdown } from "../hooks/use-otp-countdown";
import { partnerRoutes } from "../navigation/partner-routes";
import { useLanguage } from "../lib/i18n";
import { validateMobile } from "../lib/partner-validation";
import {
  isPartnerApproved,
  isPartnerOnboarded,
  isPartnerSuspended,
} from "../lib/auth-guard";
import {
  areAllMerchantPermissionsGranted,
} from "../lib/merchant-device-opt";
import {
  checkPartnerVerificationStatus,
  consumePendingGoogleLogin,
  loginWithGoogle,
  rememberPartnerLogin,
  requestEmailLoginOtp,
  requestOtp,
  verifyEmailLoginOtp,
  warmUpGoogleAuth,
} from "@/api/partner/partner-auth-api";
import type { PartnerSession } from "@/shared/types/partner";
import { PartnerIntroCarousel } from "../components/auth/PartnerIntroCarousel";

const REMEMBER_KEY = "qp.partner.rememberedPhone";
const REMEMBER_EMAIL_KEY = "qp.partner.rememberedEmail";

function GoogleGlyph() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className="size-4.5 shrink-0">
      <path
        fill="#4285F4"
        d="M23.5 12.3c0-.9-.1-1.5-.2-2.2H12v4.1h6.6a5.7 5.7 0 0 1-2.4 3.7v3h3.8c2.3-2.1 3.5-5.2 3.5-8.6Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.2 0 5.9-1.1 7.9-2.9l-3.8-3c-1.1.7-2.4 1.2-4.1 1.2-3.1 0-5.8-2.1-6.8-5H1.3v3.1A12 12 0 0 0 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.2 14.3a7.2 7.2 0 0 1 0-4.6V6.6H1.3a12 12 0 0 0 0 10.8l3.9-3.1Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.8c1.8 0 3.3.6 4.5 1.8l3.4-3.4A12 12 0 0 0 1.3 6.6l3.9 3.1c1-2.9 3.7-4.9 6.8-4.9Z"
      />
    </svg>
  );
}

export function PartnerAuthScreen() {
  const navigate = useNavigate();
  const { t } = useLanguage();
  const { setPhone, signIn, session, hydrating } = usePartnerContext();

  // Auth steps: "intro" (welcome carousel) | "phone" (login view with phone / email modes)
  const [step, setStep] = useState<"intro" | "phone">("intro");
  const [loginMethod, setLoginMethod] = useState<"phone" | "email">("phone");
  const [phoneVal, setPhoneVal] = useState("");
  const [emailVal, setEmailVal] = useState("");
  const [emailOtpVal, setEmailOtpVal] = useState("");
  const [emailOtpSent, setEmailOtpSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [showHelpModal, setShowHelpModal] = useState(false);
  const { remaining: emailResendRemaining, canResend: canResendEmailOtp, restart: restartEmailTimer } = useOtpCountdown(30);
  const lastEmailOtpAttemptRef = useRef("");

  const routeSignedInPartner = useCallback(
    async (sess: PartnerSession) => {
      let resolved = sess;
      if (!isPartnerOnboarded(resolved) && !isPartnerApproved(resolved) && resolved.email) {
        try {
          const statusRes = await checkPartnerVerificationStatus();
          if (statusRes && (statusRes.isOnboarded || statusRes.isVerified)) {
            resolved = {
              ...resolved,
              partnerId: statusRes.partnerId || resolved.partnerId,
              businessName: statusRes.businessName || resolved.businessName,
              phone: statusRes.phone || resolved.phone,
              email: statusRes.email || resolved.email,
              isOnboarded: Boolean(statusRes.isOnboarded),
              isVerified: Boolean(statusRes.isVerified),
              status: statusRes.isVerified ? "active" : statusRes.status,
            };
          }
        } catch {
          /* ignore background status fallback */
        }
      }
      signIn(resolved);
      import("@/api/core/firebase-messaging")
        .then((m) => m.requestPushNotificationPermission())
        .catch(() => {});
      import("@/api/core/native-push")
        .then((m) => m.syncPartnerFcmTokenWithIdentity(resolved))
        .catch(() => {});

      if (isPartnerSuspended(resolved)) {
        navigate({ to: partnerRoutes.suspended, replace: true });
      } else if (!areAllMerchantPermissionsGranted()) {
        const nextDest = !isPartnerOnboarded(resolved)
          ? partnerRoutes.registration
          : isPartnerApproved(resolved)
            ? partnerRoutes.orders
            : partnerRoutes.registrationSubmitted;
        navigate({ to: partnerRoutes.permissions, search: { next: nextDest }, replace: true });
      } else if (!isPartnerOnboarded(resolved)) {
        navigate({ to: partnerRoutes.registration, replace: true });
      } else if (!isPartnerApproved(resolved)) {
        navigate({ to: partnerRoutes.registrationSubmitted, replace: true });
      } else {
        navigate({ to: partnerRoutes.orders, replace: true });
      }
    },
    [navigate, signIn],
  );

  // Auto-detect mode from URL params if direct login requested
  useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      if (params.get("step") === "login" || params.get("mode") === "login") {
        setStep("phone");
      }
      if (params.get("method") === "email") {
        setStep("phone");
        setLoginMethod("email");
      }
    }
  }, []);

  // Redirect immediately if already authenticated or restricted
  useEffect(() => {
    const onRestricted = () => {
      navigate({ to: partnerRoutes.suspended, replace: true });
    };
    window.addEventListener(ACCOUNT_RESTRICTED_EVENT, onRestricted);
    if (readRestrictionNotice("partner")) {
      navigate({ to: partnerRoutes.suspended, replace: true });
      return () => window.removeEventListener(ACCOUNT_RESTRICTED_EVENT, onRestricted);
    }
    if (!hydrating && session && session.token) {
      if (isPartnerSuspended(session)) {
        navigate({ to: partnerRoutes.suspended, replace: true });
      } else if (!areAllMerchantPermissionsGranted()) {
        const nextDest = !isPartnerOnboarded(session)
          ? partnerRoutes.registration
          : isPartnerApproved(session)
            ? partnerRoutes.orders
            : partnerRoutes.registrationSubmitted;
        navigate({ to: partnerRoutes.permissions, search: { next: nextDest }, replace: true });
      } else if (isPartnerApproved(session)) {
        navigate({ to: partnerRoutes.orders, replace: true });
      } else if (isPartnerOnboarded(session)) {
        navigate({ to: partnerRoutes.registrationSubmitted, replace: true });
      } else {
        navigate({ to: partnerRoutes.registration, replace: true });
      }
    }
    return () => window.removeEventListener(ACCOUNT_RESTRICTED_EVENT, onRestricted);
  }, [hydrating, session, navigate]);

  // Pre-warm Firebase Google Auth SDK & complete any mobile-browser redirect sign-in on mount
  useEffect(() => {
    warmUpGoogleAuth();
    let active = true;
    void consumePendingGoogleLogin()
      .then((sess) => {
        if (!active || !sess) return;
        rememberPartnerLogin(true);
        return routeSignedInPartner(sess);
      })
      .catch((cause) => {
        if (active && ((cause instanceof ApiError && cause.restriction) || readRestrictionNotice("partner"))) {
          navigate({ to: partnerRoutes.suspended, replace: true });
          return;
        }
        if (active && cause instanceof Error) {
          toast.error(cause.message);
        }
      });
    return () => {
      active = false;
    };
  }, [routeSignedInPartner]);

  // Restore remembered phone number and email
  useEffect(() => {
    const savedPhone = window.localStorage.getItem(REMEMBER_KEY);
    if (savedPhone) {
      setPhoneVal(savedPhone);
    }
    const savedEmail = window.localStorage.getItem(REMEMBER_EMAIL_KEY);
    if (savedEmail) {
      setEmailVal(savedEmail);
    }
  }, []);

  const handlePhoneSubmit = async (event?: FormEvent) => {
    event?.preventDefault();
    if (busy || sent) return;

    const message = validateMobile(phoneVal);
    if (message) {
      setError(message);
      toast.error(message);
      return;
    }
    setError(null);
    setBusy(true);

    const digits = phoneVal.replace(/\D/g, "").slice(-10);

    try {
      if (typeof window !== "undefined") {
        window.localStorage.setItem(REMEMBER_KEY, digits);
        window.localStorage.setItem("qp.partner.pendingPhone", digits);
        window.sessionStorage.setItem("qp.partner.pendingPhone", digits);
      }
      rememberPartnerLogin(true);

      // Request real OTP via Firebase / Backend
      await requestOtp(digits);
      setPhone(digits);
      setSent(true);

      window.setTimeout(() => {
        navigate({ to: partnerRoutes.otp });
      }, 250);
    } catch (cause) {
      if ((cause instanceof ApiError && cause.restriction) || readRestrictionNotice("partner")) {
        navigate({ to: partnerRoutes.suspended, replace: true });
        return;
      }
      const msg =
        cause instanceof Error ? cause.message : "Unable to connect to server. Please try again.";
      setError(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleGoogle = async () => {
    if (googleBusy) return;
    setGoogleBusy(true);
    try {
      rememberPartnerLogin(true);
      const sess = await loginWithGoogle();
      await routeSignedInPartner(sess);
    } catch (cause) {
      if ((cause instanceof ApiError && cause.restriction) || readRestrictionNotice("partner")) {
        navigate({ to: partnerRoutes.suspended, replace: true });
        return;
      }
      const msg = cause instanceof Error ? cause.message : "Google Sign In was cancelled or failed";
      if (!msg.includes("cancelled") && !msg.includes("Redirecting")) {
        toast.error(msg);
      }
    } finally {
      setGoogleBusy(false);
    }
  };

  const handleSendEmailOtp = async (event?: FormEvent) => {
    event?.preventDefault();
    if (busy) return;
    const cleanEmail = emailVal.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      const msg = "Please enter a valid registered email address.";
      setError(msg);
      toast.error(msg);
      return;
    }

    setError(null);
    setBusy(true);
    try {
      window.localStorage.setItem(REMEMBER_EMAIL_KEY, cleanEmail);
      rememberPartnerLogin(true);
      await requestEmailLoginOtp(cleanEmail);
      setEmailOtpSent(true);
      setEmailOtpVal("");
      lastEmailOtpAttemptRef.current = "";
      restartEmailTimer();
      toast.success(`6-digit OTP sent to ${cleanEmail}`);
    } catch (cause) {
      if ((cause instanceof ApiError && cause.restriction) || readRestrictionNotice("partner")) {
        navigate({ to: partnerRoutes.suspended, replace: true });
        return;
      }
      const msg =
        cause instanceof Error ? cause.message : "Unable to send email OTP. Please try again.";
      setError(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyEmailOtp = useCallback(
    async (event?: FormEvent) => {
      event?.preventDefault();
      if (busy) return;
      const cleanEmail = emailVal.trim().toLowerCase();
      const code = emailOtpVal.replace(/\D/g, "").slice(0, 6);
      if (code.length !== 6) {
        const msg = "Please enter the complete 6-digit OTP sent to your email.";
        setError(msg);
        toast.error(msg);
        return;
      }

      lastEmailOtpAttemptRef.current = code;
      setError(null);
      setBusy(true);
      try {
        rememberPartnerLogin(true);
        const sess = await verifyEmailLoginOtp(cleanEmail, code);
        toast.success("Signed in successfully!");
        await routeSignedInPartner(sess);
      } catch (cause) {
        if ((cause instanceof ApiError && cause.restriction) || readRestrictionNotice("partner")) {
          navigate({ to: partnerRoutes.suspended, replace: true });
          return;
        }
        const msg =
          cause instanceof Error ? cause.message : "Invalid OTP code. Please try again.";
        setError(msg);
        toast.error(msg);
      } finally {
        setBusy(false);
      }
    },
    [busy, emailOtpVal, emailVal, routeSignedInPartner],
  );

  useEffect(() => {
    if (
      loginMethod === "email" &&
      emailOtpSent &&
      emailOtpVal.length === 6 &&
      emailOtpVal !== lastEmailOtpAttemptRef.current &&
      !busy
    ) {
      void handleVerifyEmailOtp();
    }
  }, [loginMethod, emailOtpSent, emailOtpVal, busy, handleVerifyEmailOtp]);

  const switchLoginMethod = (next: "phone" | "email") => {
    setLoginMethod(next);
    setError(null);
    setSent(false);
    setEmailOtpSent(false);
    setEmailOtpVal("");
    lastEmailOtpAttemptRef.current = "";
  };

  const clearPhone = () => {
    setPhoneVal("");
    setError(null);
  };

  return (
    <div className="min-h-screen bg-white text-zinc-900 font-sans selection:bg-blue-500/20">
      <Toaster richColors position="top-center" />

      {/* ========================================================================= */}
      {/* STEP 1: WELCOME CAROUSEL (FULL SCREEN - MATCHES IMAGE 1 & 2)              */}
      {/* ========================================================================= */}
      {step === "intro" ? (
        <div className="w-full h-full animate-in fade-in duration-300">
          <PartnerIntroCarousel
            onLoginClick={() => setStep("phone")}
            onSignUpClick={() => setStep("phone")}
          />
        </div>
      ) : (
        /* ======================================================================= */
        /* STEP 2: PHONE NUMBER LOGIN & REGISTRATION SCREEN                        */
        /* ======================================================================= */
        <div className="min-h-screen flex flex-col justify-between max-w-sm sm:max-w-md mx-auto w-full px-5 pt-2 pb-[max(1.5rem,calc(env(safe-area-inset-bottom,0px)+0.75rem))] animate-in fade-in duration-200">
          {/* Top Navigation Bar */}
          <div>
            <div className="flex items-center justify-between pt-[max(0.75rem,calc(env(safe-area-inset-top,0px)+0.5rem))]">
              <button
                type="button"
                onClick={() => setStep("intro")}
                className="size-9 rounded-full bg-zinc-100 hover:bg-zinc-200 text-zinc-700 flex items-center justify-center transition-all cursor-pointer active:scale-95"
                aria-label="Back to home"
              >
                <ArrowLeft className="size-4" />
              </button>
            </div>

            {/* Brand Header with Pure White Lockup on Partner App Blue Pill */}
            <div className="flex flex-col items-center justify-center pt-8 pb-5">
              <div className="inline-flex items-center justify-center rounded-2xl bg-[#0055ff] px-6 py-3 shadow-sm">
                <img
                  src="/quickpress-partner-onboarding-logo.png"
                  alt="QuickPress Partner Onboarding"
                  className="h-10 w-auto object-contain mx-auto"
                />
              </div>
            </div>

            {/* Instruction Prompt */}
            <p className="text-center text-sm font-medium text-zinc-600 mb-6 px-4 leading-relaxed">
              {loginMethod === "email"
                ? emailOtpSent
                  ? t(
                      `Enter the 6-digit login code sent to ${emailVal.trim().toLowerCase()}`,
                      `Enter the 6-digit login code sent to ${emailVal.trim().toLowerCase()}`,
                    )
                  : t(
                      "Enter your registered partner email or Gmail to receive a login OTP.",
                      "Enter your registered partner email or Gmail to receive a login OTP.",
                    )
                : t(
                    "Enter your mobile number to log in or register your store. We will send an OTP to continue.",
                    "Enter your mobile number to log in or register your store. We will send an OTP to continue.",
                  )}
            </p>

            {/* Phone or Registered Email Login Form */}
            {loginMethod === "phone" ? (
              <form onSubmit={handlePhoneSubmit} className="space-y-4">
                <div
                  className={`flex h-13 items-center rounded-xl border bg-white px-3.5 transition-all shadow-xs ${
                    error
                      ? "border-red-500 ring-2 ring-red-100"
                      : "border-zinc-300 focus-within:border-[#2563eb] focus-within:ring-2 focus-within:ring-blue-100"
                  }`}
                >
                  {/* Country Code Pill */}
                  <div className="flex items-center gap-1.5 pr-3 border-r border-zinc-200 text-zinc-900 font-bold text-sm select-none">
                    <span className="text-base">🇮🇳</span>
                    <span>+91</span>
                  </div>

                  {/* Phone Input */}
                  <input
                    id="partner-phone-input"
                    type="tel"
                    inputMode="numeric"
                    autoComplete="tel-national"
                    maxLength={10}
                    value={phoneVal}
                    onChange={(e) => {
                      setPhoneVal(e.target.value.replace(/\D/g, "").slice(0, 10));
                      if (error) {
                        setError(null);
                      }
                    }}
                    placeholder={t("Enter phone number", "Enter phone number")}
                    className="w-full pl-3 text-base font-semibold text-zinc-950 placeholder:text-zinc-400 placeholder:font-normal outline-none bg-transparent"
                    autoFocus
                  />

                  {phoneVal.length > 0 && (
                    <button
                      type="button"
                      onClick={clearPhone}
                      className="w-5 h-5 rounded-full bg-zinc-200 text-zinc-600 hover:bg-zinc-300 flex items-center justify-center shrink-0 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>

                {/* Error Callout */}
                {error && (
                  <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-950 space-y-1 animate-in fade-in duration-200">
                    <div className="flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                      <p className="text-xs font-semibold leading-relaxed text-red-700">{error}</p>
                    </div>
                  </div>
                )}

                {/* Send OTP Button (Grey when disabled, Vibrant Blue when 10 digits) */}
                <button
                  type="submit"
                  disabled={phoneVal.length !== 10 || busy}
                  className={`w-full h-12 rounded-xl font-bold text-sm tracking-wide transition-all flex items-center justify-center gap-2 ${
                    phoneVal.length === 10 && !busy
                      ? "bg-[#2563eb] hover:bg-[#1d4ed8] text-white shadow-sm active:scale-[0.98] cursor-pointer"
                      : "bg-zinc-200 text-zinc-400 cursor-not-allowed"
                  }`}
                >
                  {busy ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>{t("Sending OTP...", "Sending OTP...")}</span>
                    </>
                  ) : (
                    <span>{t("Continue with OTP", "Continue with OTP")}</span>
                  )}
                </button>
              </form>
            ) : !emailOtpSent ? (
              <form onSubmit={handleSendEmailOtp} className="space-y-4">
                <div
                  className={`flex h-13 items-center rounded-xl border bg-white px-3.5 transition-all shadow-xs ${
                    error
                      ? "border-red-500 ring-2 ring-red-100"
                      : "border-zinc-300 focus-within:border-[#2563eb] focus-within:ring-2 focus-within:ring-blue-100"
                  }`}
                >
                  <Mail className="w-4.5 h-4.5 text-zinc-400 shrink-0" />
                  <input
                    id="partner-email-input"
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    value={emailVal}
                    onChange={(e) => {
                      setEmailVal(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder={t("Enter registered email address", "Enter registered email address")}
                    className="w-full pl-3 text-base font-semibold text-zinc-950 placeholder:text-zinc-400 placeholder:font-normal outline-none bg-transparent"
                    autoFocus
                  />
                  {emailVal.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setEmailVal("");
                        setError(null);
                      }}
                      className="w-5 h-5 rounded-full bg-zinc-200 text-zinc-600 hover:bg-zinc-300 flex items-center justify-center shrink-0 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>

                {error && (
                  <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-950 space-y-1 animate-in fade-in duration-200">
                    <div className="flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                      <p className="text-xs font-semibold leading-relaxed text-red-700">{error}</p>
                    </div>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={!emailVal.trim() || busy}
                  className={`w-full h-12 rounded-xl font-bold text-sm tracking-wide transition-all flex items-center justify-center gap-2 ${
                    emailVal.trim() && !busy
                      ? "bg-[#2563eb] hover:bg-[#1d4ed8] text-white shadow-sm active:scale-[0.98] cursor-pointer"
                      : "bg-zinc-200 text-zinc-400 cursor-not-allowed"
                  }`}
                >
                  {busy ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>{t("Sending OTP...", "Sending OTP...")}</span>
                    </>
                  ) : (
                    <span>{t("Send Email OTP", "Send Email OTP")}</span>
                  )}
                </button>
              </form>
            ) : (
              <form onSubmit={handleVerifyEmailOtp} className="space-y-4">
                <div className="flex items-center justify-between text-xs px-1">
                  <span className="font-semibold text-zinc-600 truncate max-w-[220px]">
                    {emailVal.trim().toLowerCase()}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setEmailOtpSent(false);
                      setEmailOtpVal("");
                      setError(null);
                    }}
                    className="font-bold text-[#2563eb] hover:underline cursor-pointer shrink-0"
                  >
                    {t("Change email", "Change email")}
                  </button>
                </div>

                <div
                  className={`flex h-13 items-center rounded-xl border bg-white px-3.5 transition-all shadow-xs ${
                    error
                      ? "border-red-500 ring-2 ring-red-100"
                      : "border-zinc-300 focus-within:border-[#2563eb] focus-within:ring-2 focus-within:ring-blue-100"
                  }`}
                >
                  <input
                    id="partner-email-otp-input"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={emailOtpVal}
                    onChange={(e) => {
                      setEmailOtpVal(e.target.value.replace(/\D/g, "").slice(0, 6));
                      if (error) setError(null);
                    }}
                    placeholder="Enter 6-digit OTP"
                    className="w-full text-center text-lg font-bold tracking-[0.35em] text-zinc-950 placeholder:text-zinc-400 placeholder:tracking-normal placeholder:font-normal outline-none bg-transparent"
                    autoFocus
                  />
                </div>

                {error && (
                  <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-950 space-y-1 animate-in fade-in duration-200">
                    <div className="flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                      <p className="text-xs font-semibold leading-relaxed text-red-700">{error}</p>
                    </div>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={emailOtpVal.length !== 6 || busy}
                  className={`w-full h-12 rounded-xl font-bold text-sm tracking-wide transition-all flex items-center justify-center gap-2 ${
                    emailOtpVal.length === 6 && !busy
                      ? "bg-[#2563eb] hover:bg-[#1d4ed8] text-white shadow-sm active:scale-[0.98] cursor-pointer"
                      : "bg-zinc-200 text-zinc-400 cursor-not-allowed"
                  }`}
                >
                  {busy ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>{t("Verifying...", "Verifying...")}</span>
                    </>
                  ) : (
                    <span>{t("Verify & Sign In", "Verify & Sign In")}</span>
                  )}
                </button>

                <div className="text-center">
                  <button
                    type="button"
                    disabled={!canResendEmailOtp || busy}
                    onClick={() => void handleSendEmailOtp()}
                    className={`text-xs font-semibold ${
                      canResendEmailOtp && !busy
                        ? "text-[#2563eb] hover:underline cursor-pointer"
                        : "text-zinc-400 cursor-not-allowed"
                    }`}
                  >
                    {canResendEmailOtp
                      ? t("Resend Email OTP", "Resend Email OTP")
                      : `Resend OTP in ${emailResendRemaining}s`}
                  </button>
                </div>
              </form>
            )}

            {/* OR Divider */}
            <div className="relative my-6">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-zinc-200" />
              </div>
              <div className="relative flex justify-center text-xs uppercase">
                <span className="bg-white px-3 font-semibold tracking-wider text-zinc-400">
                  {t("OR", "OR")}
                </span>
              </div>
            </div>

            {/* Secondary Login Options */}
            <div className="space-y-3">
              <button
                type="button"
                onClick={handleGoogle}
                disabled={googleBusy}
                className="w-full h-12 rounded-xl border border-zinc-300 hover:bg-zinc-50 active:scale-[0.98] transition-all flex items-center justify-center gap-2.5 text-zinc-800 font-semibold text-sm cursor-pointer shadow-2xs"
              >
                {googleBusy ? (
                  <Loader2 className="w-4 h-4 animate-spin text-zinc-600" />
                ) : (
                  <GoogleGlyph />
                )}
                <span>{t("Login with Google", "Login with Google")}</span>
              </button>

              <button
                type="button"
                onClick={() => switchLoginMethod(loginMethod === "phone" ? "email" : "phone")}
                className="w-full h-12 rounded-xl border border-zinc-200 hover:bg-zinc-50 active:scale-[0.98] transition-all flex items-center justify-center gap-2.5 text-zinc-700 font-semibold text-sm cursor-pointer"
              >
                {loginMethod === "phone" ? (
                  <>
                    <Mail className="size-4 text-zinc-600" />
                    <span>{t("Login with Registered Email", "Login with Registered Email")}</span>
                  </>
                ) : (
                  <>
                    <Phone className="size-4 text-zinc-600" />
                    <span>{t("Login with Mobile Number", "Login with Mobile Number")}</span>
                  </>
                )}
              </button>
            </div>

            {/* Need Help Link */}
            <div className="text-center mt-6">
              <button
                type="button"
                onClick={() => setShowHelpModal(true)}
                className="text-xs font-semibold text-[#2563eb] hover:underline cursor-pointer"
              >
                {t("Need help with login", "Need help with login")}
              </button>
            </div>
          </div>

          {/* Footer Branding */}
          <div className="text-center pt-8 pb-3">
            <p className="text-[11px] text-zinc-400 flex items-center justify-center gap-1.5 font-medium">
              <ShieldCheck className="size-3.5 text-emerald-600" />
              {t("QuickPress Partner Portal · Secure 256-bit Login", "QuickPress Partner Portal · Secure 256-bit Login")}
            </p>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* QUICK PARTNER SUPPORT MODAL ("Need help with login")                      */}
      {/* ========================================================================= */}
      {showHelpModal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="w-full max-w-sm rounded-3xl bg-white p-6 shadow-xl space-y-4 animate-in slide-in-from-bottom duration-200">
            <div className="flex items-center justify-between pb-2 border-b border-zinc-100">
              <div className="flex items-center gap-2">
                <Headphones className="size-5 text-[#2563eb]" />
                <h3 className="font-bold text-base text-zinc-950">{t("Partner Support", "Partner Support")}</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowHelpModal(false)}
                className="size-8 rounded-full bg-zinc-100 hover:bg-zinc-200 text-zinc-600 flex items-center justify-center cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>

            <p className="text-xs text-zinc-600 leading-relaxed">
              {t("If your phone number has changed or you are facing OTP issues, contact our Merchant Onboarding team directly:", "If your phone number has changed or you are facing OTP issues, contact our Merchant Onboarding team directly:")}
            </p>

            <div className="space-y-2.5 pt-1">
              <a
                href="https://wa.me/919258730561?text=Hi%20QuickPress%20Partner%20Support%2C%20I%20need%20help%20logging%20in%20to%20my%20store."
                target="_blank"
                rel="noreferrer"
                className="w-full py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center justify-center gap-2 transition-all cursor-pointer"
              >
                <MessageSquare className="size-4" />
                <span>{t("Chat on WhatsApp Support", "Chat on WhatsApp Support")}</span>
              </a>

              <a
                href="tel:+919258730561"
                className="w-full py-3 px-4 rounded-xl border border-zinc-200 hover:bg-zinc-50 text-zinc-800 font-bold text-xs flex items-center justify-center gap-2 transition-all cursor-pointer"
              >
                <Phone className="size-4" />
                <span>{t("Call Helpline (+91 92587 30561)", "Call Helpline (+91 92587 30561)")}</span>
              </a>
            </div>

            <button
              type="button"
              onClick={() => setShowHelpModal(false)}
              className="w-full py-2 text-xs font-semibold text-zinc-500 hover:text-zinc-800 text-center block cursor-pointer"
            >
              {t("Dismiss", "Dismiss")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

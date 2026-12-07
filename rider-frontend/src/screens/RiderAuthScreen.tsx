import { useNavigate, Link } from "@tanstack/react-router";
import { Loader2, AlertCircle, X, Globe } from "lucide-react";
import React, { useEffect, useState, type FormEvent } from "react";

import { useRiderContext } from "../context/RiderContext";
import { checkRiderRegistered, sendOtp } from "../api/rider/rider-auth-api";
import { readSession } from "../api/core/session-store";
import { resolvePostAuthDestination } from "../lib/auth-guard";
import { useLanguage } from "../lib/i18n";
import { QuickPressLogo } from "../components/common/QuickPressLogo";
import { triggerHaptic } from "../lib/captain-audio";

export function RiderAuthScreen() {
  const navigate = useNavigate();
  const { phone, setPhone } = useRiderContext();
  const { t, selectedLanguageObj, openLanguageModal } = useLanguage();

  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [phoneNumber, setPhoneNumber] = useState(() => {
    if (phone) return phone.replace(/\D/g, "").slice(-10);
    if (typeof window !== "undefined") {
      try {
        const stored =
          window.sessionStorage.getItem("qp.rider.pendingPhone") ||
          window.localStorage.getItem("qp.rider.pendingPhone");
        if (stored) return stored.replace(/\D/g, "").slice(-10);
      } catch {
        /* ignore */
      }
    }
    return "";
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsRegistrationCta, setNeedsRegistrationCta] = useState(false);

  // Fast synchronous session check: redirect immediately only for valid non-suspended sessions
  useEffect(() => {
    const sess = readSession("rider") || readSession();
    if (sess && sess.token) {
      const dest = resolvePostAuthDestination(sess);
      if (dest !== "/auth") {
        navigate({ to: dest, replace: true });
      }
    }
  }, [navigate]);

  const sendOtpAndProceed = async (cleanNumber: string, mode: "login" | "register") => {
    setPhone(cleanNumber);
    if (typeof window !== "undefined") {
      window.sessionStorage.setItem("qp.rider.pendingPhone", cleanNumber);
      window.localStorage.setItem("qp.rider.pendingPhone", cleanNumber);
      window.sessionStorage.setItem("qp.rider.authMode", mode);
    }
    await sendOtp(cleanNumber);
    navigate({ to: "/otp" });
  };

  const handleSubmit = async (e?: FormEvent, forcedMode?: "login" | "register") => {
    if (e) e.preventDefault();
    const cleanNumber = phoneNumber.replace(/\D/g, "");
    const effectiveMode = forcedMode || authMode;

    if (cleanNumber.length !== 10) {
      setError(t("auth.validPhone", "Enter a valid 10 digit mobile number"));
      setNeedsRegistrationCta(false);
      return;
    }

    setError(null);
    setNeedsRegistrationCta(false);
    setLoading(true);
    triggerHaptic(15);

    try {
      const regCheck = await checkRiderRegistered(cleanNumber);
      const statusStr = String(regCheck.status || "").toLowerCase();

      if (statusStr === "suspended" || statusStr === "blocked") {
        setError(
          t(
            "auth.accountSuspended",
            "Your Captain account is suspended. Please contact QuickPress Support."
          )
        );
        return;
      }

      if (effectiveMode === "login") {
        if (!regCheck.ok) {
          setError(
            regCheck.error ||
              t("Unable to verify Captain registration. Please try again.")
          );
          return;
        }
        if (!regCheck.isRegistered) {
          setError(
            t(
              "auth.notRegisteredError",
              "This mobile number is not registered as a QuickPress Captain. Please complete Captain registration first."
            )
          );
          setNeedsRegistrationCta(true);
          return;
        }
      }

      await sendOtpAndProceed(cleanNumber, effectiveMode);
    } catch (err: any) {
      setError(err?.message || t("Failed to send OTP. Please check connection."));
    } finally {
      setLoading(false);
    }
  };

  const clearPhone = () => {
    setPhoneNumber("");
    setError(null);
    setNeedsRegistrationCta(false);
  };

  return (
    <div
      className="relative flex flex-col flex-1 w-full min-h-[100dvh] max-w-md mx-auto bg-white text-neutral-900 select-none justify-between px-5 overflow-y-auto"
      style={{
        paddingTop: "max(env(safe-area-inset-top, 0px) + 12px, 20px)",
        paddingBottom: "max(env(safe-area-inset-bottom, 0px) + 12px, 20px)",
      }}
    >
      {/* 1. Header with Language Selector & Official QuickPress Brand Logo */}
      <div>
        <div className="flex items-center justify-end pb-2">
          <button
            type="button"
            onClick={() => openLanguageModal()}
            aria-label={t("Select language")}
            className="flex items-center gap-1 px-2.5 py-1 bg-neutral-100 rounded-full text-xs font-bold text-neutral-700 hover:bg-neutral-200 transition-colors"
          >
            <Globe className="w-3.5 h-3.5 text-neutral-600" />
            <span>{selectedLanguageObj.nativeName}</span>
          </button>
        </div>

        {/* Official Brand Logo */}
        <div className="pt-2 pb-5">
          <QuickPressLogo size="lg" showSubtitle={true} subtitleText={t("app.partner", "DELIVERY PARTNER")} />
        </div>

        {/* Heading & Subtitle */}
        <div className="text-center pb-4 pt-2">
          <h2 className="text-xl font-black text-neutral-950 tracking-tight">
            {t("auth.enterPhoneHeading", "Enter your mobile number")}
          </h2>
          <p className="text-xs font-semibold text-neutral-500 mt-1.5">
            {t("auth.enterPhoneSubtitle", "Login or register as a Captain with 0% commission & daily payouts")}
          </p>
        </div>

        {/* Captain Login vs New Registration Mode Selector */}
        <div className="grid grid-cols-2 gap-1.5 p-1 bg-neutral-100 rounded-2xl mb-4 border border-neutral-200">
          <button
            type="button"
            onClick={() => {
              setAuthMode("login");
              setError(null);
              setNeedsRegistrationCta(false);
            }}
            className={`h-9 rounded-xl text-xs font-black transition-all cursor-pointer ${
              authMode === "login"
                ? "bg-neutral-950 text-white shadow-xs"
                : "text-neutral-600 hover:text-neutral-900"
            }`}
          >
            {t("auth.modeLogin", "Captain Login")}
          </button>
          <button
            type="button"
            onClick={() => {
              setAuthMode("register");
              setError(null);
              setNeedsRegistrationCta(false);
            }}
            className={`h-9 rounded-xl text-xs font-black transition-all cursor-pointer ${
              authMode === "register"
                ? "bg-[#00C853] text-white shadow-xs"
                : "text-neutral-600 hover:text-neutral-900"
            }`}
          >
            {t("auth.modeRegister", "New Registration")}
          </button>
        </div>

        {/* 2. Phone Input Form */}
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="relative flex items-center h-14 bg-white border-2 border-neutral-200 rounded-2xl focus-within:border-[#00C853] focus-within:shadow-xs transition-all px-4 gap-2.5">
            <div className="flex items-center gap-1.5 pr-2.5 border-r border-neutral-200 text-sm font-black text-neutral-800 shrink-0">
              <span className="text-base leading-none">🇮🇳</span>
              <span>+91</span>
            </div>

            <input
              type="tel"
              maxLength={10}
              placeholder={t("auth.enterPhone", "Enter mobile number")}
              value={phoneNumber}
                onChange={(e) => {
                const val = e.target.value.replace(/\D/g, "");
                setPhoneNumber(val);
                if (error) setError(null);
                if (needsRegistrationCta) setNeedsRegistrationCta(false);
              }}
              className="w-full h-full bg-transparent text-base font-black text-neutral-900 tracking-wider placeholder:text-neutral-400 focus:outline-none"
              autoFocus
            />

            {phoneNumber.length > 0 && (
              <button
                type="button"
                onClick={clearPhone}
                aria-label={t("Clear phone number")}
                className="flex items-center justify-center w-5 h-5 rounded-full bg-neutral-200 hover:bg-neutral-300 text-neutral-600"
              >
                <X className="w-3.5 h-3.5 stroke-[2.5]" />
              </button>
            )}
          </div>

          {/* Error Message */}
          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-left space-y-2.5">
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <p className="text-xs font-bold text-red-700 leading-tight">{error}</p>
              </div>
              {needsRegistrationCta && (
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => {
                    setAuthMode("register");
                    void handleSubmit(undefined, "register");
                  }}
                  className="w-full h-9 rounded-xl bg-[#00C853] hover:bg-[#00B248] text-white text-xs font-black tracking-wide transition-all cursor-pointer active:scale-98"
                >
                  {t("auth.registerNewCaptainCta", "Register New Captain & Verify OTP")}
                </button>
              )}
            </div>
          )}

          <div className="px-1 space-y-1">
            <p className="text-xs font-medium text-neutral-500">
              {t("auth.validPhone", "Enter a valid 10 digit mobile number")}
            </p>
          </div>
        </form>
      </div>

      {/* 3. Bottom Green Action Button & Terms */}
      <div className="pt-4 pb-2 space-y-3">
        <button
          type="button"
          onClick={() => handleSubmit()}
          disabled={loading || phoneNumber.length !== 10}
          className="w-full h-13.5 flex items-center justify-center bg-[#00C853] hover:bg-[#00B248] disabled:opacity-50 disabled:cursor-not-allowed text-white font-black text-sm tracking-wide rounded-2xl shadow-lg shadow-emerald-500/25 active:scale-98 transition-all"
        >
          {loading ? (
            <Loader2 className="w-5 h-5 animate-spin text-white" />
          ) : (
            <span>
              {authMode === "register"
                ? t("auth.registerWithOtp", "Verify OTP & Start Registration")
                : t("auth.continueWithOtp", "Continue with OTP")}
            </span>
          )}
        </button>

        <p className="text-[11.5px] text-neutral-500 text-center font-medium leading-relaxed px-2">
          {t("By continuing, you acknowledge our")}{" "}
          <a
            href="https://withquickpress.com/#privacy"
            target="_blank"
            rel="noreferrer"
            className="font-bold text-neutral-800 underline hover:text-[#00C853] transition-colors cursor-pointer"
          >
            {t("Privacy Policy")}
          </a>{" "}
          {t("and agree to the")}{" "}
          <a
            href="https://withquickpress.com/#terms"
            target="_blank"
            rel="noreferrer"
            className="font-bold text-neutral-800 underline hover:text-[#00C853] transition-colors cursor-pointer"
          >
            {t("Terms & Conditions")}
          </a>.
        </p>
      </div>
    </div>
  );
}

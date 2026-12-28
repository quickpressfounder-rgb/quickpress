import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";

import "../styles.css";
import { reportLovableError } from "@/shared/lib/lovable-error-reporting";
import { startAdminAutoRefresh } from "@/api/admin/admin-auth-api";
import { readSession, subscribeSession } from "@/api/core/session-store";
import { adminLoginWithGoogle, fetchMyAdminAccount, sendStaffEmailOtp, verifyAdminTwoFactor, verifyStaffEmailOtpCode, adminEmailPasswordLogin } from "@/api/auth";
import { getDefaultRouteForAccount } from "@/lib/rbac";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function StaffLoginForm({ defaultMessage }: { defaultMessage: string }) {
  const [authMode, setAuthMode] = useState<"otp" | "password">("otp");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [otp, setOtp] = useState("");
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [otpSentTo, setOtpSentTo] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [infoMessage, setInfoMessage] = useState("");

  const finishLogin = () => {
    const latest = readSession("admin")?.account || null;
    const target = getDefaultRouteForAccount(latest);
    window.location.href = window.location.origin + target;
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
      setErrorMessage(err?.message || "Email is not enrolled or active in QuickPress Staff Directory.");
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
      await verifyStaffEmailOtpCode({ email: email.trim().toLowerCase(), otp: otp.trim() });
      finishLogin();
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
      setErrorMessage(err?.message || "Invalid credentials or staff account restricted.");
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
      finishLogin();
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
      await fetchMyAdminAccount().catch(() => null);
      finishLogin();
    } catch (err: any) {
      setErrorMessage(err?.message || "Google email is not enrolled or active in QuickPress Staff Directory.");
    } finally {
      setLoading(false);
    }
  };

  const waitingForCode = (authMode === "otp" && Boolean(otpSentTo)) || (authMode === "password" && Boolean(challengeId));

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
            authMode === "otp" ? "bg-[#171717] text-white" : "text-[#535862] hover:text-[#171717]"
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
            authMode === "password" ? "bg-[#171717] text-white" : "text-[#535862] hover:text-[#171717]"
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
        <span className="shrink mx-3 text-[11px] font-medium text-[#717680]">OR</span>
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

function hardReloadLatestConsole(targetPath?: string) {
  if (typeof window === "undefined") return;
  try {
    if ("caches" in window) {
      void caches.keys().then((names) => {
        for (const name of names) void caches.delete(name);
      });
    }
  } catch {
    // Ignore CacheStorage access errors
  }
  const raw = targetPath || window.location.pathname || "/dashboard";
  const dest = raw === "/" ? "/dashboard" : raw;
  const url = new URL(dest, window.location.origin);
  url.searchParams.set("_v", String(Date.now()));
  window.location.replace(url.toString());
}

function isChunkLoadError(msg: string): boolean {
  const lower = msg.toLowerCase();
  return (
    lower.includes("failed to fetch dynamically imported module") ||
    lower.includes("error loading dynamically imported module") ||
    lower.includes("loading chunk") ||
    lower.includes("importing a module script failed") ||
    lower.includes("unable to preload css")
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  const router = useRouter();
  const errorMessageProp =
    error instanceof Error
      ? error.message
      : typeof error === "object" && error !== null && "message" in error
        ? String((error as { message?: unknown }).message ?? "")
        : "";
  const errorMsg = String(errorMessageProp || error || "");

  // Suppress expected auth perimeter notices from polluting browser DevTools console
  if (
    import.meta.env.DEV &&
    !errorMsg.includes("perimeter authentication") &&
    !errorMsg.includes("Zero Trust") &&
    !errorMsg.includes("headers not found")
  ) {
    console.error("Root boundary caught error:", error);
  }

  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });

    // 1. If Cloudflare Access redirected with logged_out, clear storage and reload clean root
    if (typeof window !== "undefined" && window.location.search.includes("__cf_access_message=logged_out")) {
      try {
        localStorage.removeItem("admin_session");
        sessionStorage.clear();
      } catch {}
      window.location.replace("/");
      return;
    }

    // 2. Automatic recovery for stale bundle chunk / deployment mismatch errors
    if (typeof window !== "undefined" && isChunkLoadError(errorMsg)) {
      const countKey = "__qp_chunk_reload_count";
      const tsKey = "__qp_chunk_reload_ts";
      const now = Date.now();
      const last = Number(sessionStorage.getItem(tsKey) || "0");
      const count = now - last > 15000 ? 0 : Number(sessionStorage.getItem(countKey) || "0");
      if (count < 1) {
        sessionStorage.setItem(tsKey, String(now));
        sessionStorage.setItem(countKey, String(count + 1));
        hardReloadLatestConsole(window.location.pathname);
      }
    }
  }, [error, errorMsg]);

  // If redirecting from Cloudflare logged_out parameter, do not display error screen
  if (typeof window !== "undefined" && window.location.search.includes("__cf_access_message=logged_out")) {
    return null;
  }

  const chunkErr = isChunkLoadError(errorMsg);
  const isAuthError =
    !chunkErr &&
    (errorMsg.includes("Cloudflare") ||
      errorMsg.includes("perimeter") ||
      errorMsg.includes("headers") ||
      errorMsg.includes("Zero Trust") ||
      errorMsg.includes("Staff") ||
      errorMsg.includes("staff") ||
      errorMsg.includes("authentication") ||
      errorMsg.includes("enrolled"));

  return (
    <div className="flex min-h-screen items-center justify-center bg-zinc-50 px-4 text-zinc-900">
      <div className="max-w-md w-full text-center p-8 bg-white rounded-3xl border border-zinc-200 shadow-xl">
        <div className="size-12 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center mx-auto mb-4 font-black text-xl shadow-2xs">
          QP
        </div>
        <h1 className="text-xl font-black tracking-tight text-zinc-950">
          {chunkErr
            ? "Updating QuickPress Admin..."
            : isAuthError
            ? "Staff Console Authentication"
            : "Something went wrong"}
        </h1>

        {isAuthError ? (
          <StaffLoginForm defaultMessage={errorMessageProp || "Enter your registered staff email to access your role console."} />
        ) : (
          <>
            <p className="mt-2 text-xs text-zinc-600 break-words">
              {chunkErr
                ? "A newer version of the console was deployed. Click below to load the latest console."
                : errorMessageProp || "An unexpected view error occurred. Retry or reload the console."}
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              {!chunkErr && (
                <button
                  type="button"
                  onClick={() => {
                    reset();
                    void router.invalidate();
                  }}
                  className="inline-flex items-center justify-center rounded-xl border border-zinc-300 bg-white px-5 py-2.5 text-xs font-bold text-zinc-800 transition-all hover:bg-zinc-50 active:scale-95 cursor-pointer"
                >
                  Retry View
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (typeof window !== "undefined") {
                    try {
                      sessionStorage.removeItem("__qp_chunk_reload_count");
                      sessionStorage.removeItem("__qp_chunk_reload_ts");
                    } catch {}
                    hardReloadLatestConsole(window.location.pathname);
                  }
                }}
                className="inline-flex items-center justify-center rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-extrabold text-white transition-all hover:bg-emerald-500 active:scale-95 shadow-md shadow-emerald-600/20 cursor-pointer"
              >
                Reload Console
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}


export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "QuickPress Admin — Operations Console" },
      {
        name: "description",
        content: "Operate QuickPress: orders, customers, partners, riders, pricing and payouts.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:ital,wght@0,300;0,400;0,500;0,600;0,700;0,800;0,900;1,400;1,700&family=Geist:wght@300;400;500;600;700;800;900&family=Inter:wght@400;500;600;700;800;900&display=swap",
      },
      { rel: "icon", href: "/favicon.ico", type: "image/x-icon" },
    ],
    scripts: [
      {
        src: "https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js",
        defer: true,
      },
    ],
  }),

  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className="light bg-[#fafafa]" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body className="min-h-screen bg-[#fafafa] text-[#717680] text-[14px] leading-[21px] antialiased selection:bg-[#286cf0]/15 selection:text-[#171717]" suppressHydrationWarning>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();

  useEffect(() => {
    if (typeof window === "undefined") return;
    return startAdminAutoRefresh();
  }, []);

  useEffect(() => {
    import("@/api/core/onesignal").then((m) => m.initOneSignal()).catch(() => {});
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;

    // 1. Clean Cloudflare logged_out and cache-bust (_v) query params from URL without reloading
    if (window.location.search.includes("__cf_access_message=logged_out") || window.location.search.includes("logged_out")) {
      try {
        localStorage.removeItem("admin_session");
        sessionStorage.clear();
      } catch {}
      window.history.replaceState({}, document.title, window.location.pathname);
    } else if (window.location.search.includes("_v=")) {
      const cleaned = new URL(window.location.href);
      cleaned.searchParams.delete("_v");
      window.history.replaceState({}, document.title, cleaned.pathname + cleaned.search + cleaned.hash);
    }

    // Clear chunk retry counter once app mounts cleanly
    const healthyTimer = window.setTimeout(() => {
      try {
        sessionStorage.removeItem("__qp_chunk_reload_count");
        sessionStorage.removeItem("__qp_chunk_reload_ts");
      } catch {}
    }, 2500);

    // 2. Auto-reload on stale bundle chunk after deployment
    const onPreloadError = (event: Event) => {
      event.preventDefault?.();
      const countKey = "__qp_chunk_reload_count";
      const tsKey = "__qp_chunk_reload_ts";
      const now = Date.now();
      const last = parseInt(sessionStorage.getItem(tsKey) || "0", 10);
      const count = now - last > 15000 ? 0 : parseInt(sessionStorage.getItem(countKey) || "0", 10);
      if (count < 1) {
        sessionStorage.setItem(tsKey, String(now));
        sessionStorage.setItem(countKey, String(count + 1));
        hardReloadLatestConsole(window.location.pathname);
      }
    };
    window.addEventListener("vite:preloadError", onPreloadError);
    return () => {
      window.clearTimeout(healthyTimer);
      window.removeEventListener("vite:preloadError", onPreloadError);
    };
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      <Outlet />
    </QueryClientProvider>
  );
}

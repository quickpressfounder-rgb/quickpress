import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useNavigate,
  useRouter,
  useRouterState,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { Component, useEffect, useState, type ErrorInfo, type ReactNode } from "react";
import {
  AlertTriangle,
  RotateCcw,
  Home,
  RefreshCw,
} from "lucide-react";

import appCss from "../styles.css?url";
import { reportAppError } from "../shared/lib/lovable-error-reporting";
import { RiderProvider } from "../context/RiderContext";
import { LanguageProvider } from "../lib/i18n";
import { safeStorage } from "../lib/safe-storage";
import { configureSessionRole, readSession } from "../api/core/session-store";
import { getRouteGateRedirect } from "../lib/auth-guard";

configureSessionRole("rider");

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F9FAFC] px-4">
      <div className="w-full max-w-md rounded-2xl border border-[#DDE5ED] bg-white p-8 text-center shadow-sm">
        <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-base font-extrabold text-[#048A4C]">
          QP
        </div>
        <h1 className="text-xl font-bold text-[#0C0C0C]">We couldn't find this screen</h1>
        <p className="mt-2 text-sm text-[#4A5568]">
          The screen you are looking for doesn't exist. Your trips and earnings remain safe.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-xl bg-[#05AC5F] px-5 py-2.5 text-sm font-semibold text-white transition-all hover:bg-[#048A4C] active:scale-95"
          >
            Go to Start
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: { error: unknown; reset: () => void }) {
  // Log full error securely to internal console only - NEVER disclose stack traces or variable names in UI
  console.error("[QuickPress Captain ErrorBoundary]", error);
  reportAppError(error, { boundary: "captain_root_error_component" });
  const router = useRouter();

  const handleTryAgain = () => {
    try {
      safeStorage.clearCorruptedCache();
    } catch { }
    router.invalidate();
    reset();
  };

  const handleFullReset = () => {
    try {
      localStorage.clear();
      sessionStorage.clear();
    } catch { }
    window.location.href = "/";
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#F9FAFC] px-4 py-8 select-none text-[#0C0C0C]">
      <div className="w-full max-w-md rounded-2xl border border-[#DDE5ED] bg-white p-7 text-center shadow-sm">
        <div className="mx-auto flex size-12 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-[#048A4C] mb-4">
          <AlertTriangle className="size-6 stroke-[2]" />
        </div>

        <h1 className="text-xl font-bold text-[#0C0C0C]">This screen took a quick pause</h1>
        <p className="mt-2 text-sm text-[#4A5568] leading-relaxed">
          A temporary issue occurred while loading this screen. Your trips and earnings are safe — tap Try again or return home.
        </p>

        {/* Action Buttons */}
        <div className="mt-6 flex flex-col gap-2.5">
          <div className="flex justify-center gap-2.5">
            <button
              type="button"
              onClick={handleTryAgain}
              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#05AC5F] px-4 py-2.5 text-sm font-semibold text-white transition-all hover:bg-[#048A4C] active:scale-95 cursor-pointer"
            >
              <RotateCcw className="size-3.5 stroke-[2.2]" />
              <span>Try again</span>
            </button>
            <Link
              to="/"
              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#DDE5ED] bg-white px-4 py-2.5 text-sm font-semibold text-[#0C0C0C] transition-all hover:bg-[#F9FAFC] active:scale-95"
            >
              <Home className="size-3.5 stroke-[2]" />
              <span>Go home</span>
            </Link>
          </div>

          <button
            type="button"
            onClick={handleFullReset}
            className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#DDE5ED] bg-[#F9FAFC] px-4 py-2 text-xs font-semibold text-[#0C0C0C] hover:bg-[#EDF2F7] active:scale-95 transition-all cursor-pointer"
          >
            <RefreshCw className="size-3.5 stroke-[2]" />
            <span>Reset Cache & Re-login</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      {
        name: "viewport",
        content:
          "width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover",
      },
      { name: "theme-color", content: "#ffffff" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-status-bar-style", content: "default" },
      { title: "QuickPress Captain" },
      { name: "description", content: "QuickPress Captain Delivery Partner App" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "icon", href: "/favicon.ico", type: "image/x-icon" },
      { rel: "icon", href: "/favicon.png", type: "image/png" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className="bg-white" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `
              window.__QUICKPRESS_CONFIG__ = { API_BASE_URL: 'https://api.withquickpress.com' };
              (function() {
                if (window.__qp_fetch_patched) return;
                window.__qp_fetch_patched = true;
                var _origFetch = window.fetch;
                window.fetch = function(input, init) {
                  if (typeof input === 'string') {
                    input = input.replace(/quickpress-api-production(-3292)?\\.up\\.railway\\.app/g, 'api.withquickpress.com');
                    if (input.startsWith('/api/')) { input = 'https://api.withquickpress.com' + input; }
                  } else if (input && input.url) {
                    try {
                      var newUrl = input.url.replace(/quickpress-api-production(-3292)?\\.up\\.railway\\.app/g, 'api.withquickpress.com');
                      if (newUrl.startsWith('/api/')) { newUrl = 'https://api.withquickpress.com' + newUrl; }
                      input = new Request(newUrl, input);
                    } catch(e) {}
                  }
                  return _origFetch.call(this, input, init);
                };
              })();
            `,
          }}
        />
        <HeadContent />
      </head>
      <body
        className="min-h-screen bg-white text-slate-950 antialiased selection:bg-amber-400 selection:text-black overflow-x-clip w-full max-w-full"
        suppressHydrationWarning
      >
        <div className="min-h-dvh bg-white relative overflow-x-clip w-full max-w-full" suppressHydrationWarning>
          {children}
        </div>
        <Scripts />
      </body>
    </html>
  );
}

import { GlobalOrderDispatchListener } from "@/components/orders/GlobalOrderDispatchListener";
import { CapacitorBackHandler } from "@/components/common/CapacitorBackHandler";
import { CaptainLanguageModal } from "@/components/common/CaptainLanguageModal";
import { Toaster } from "@/shared/ui/sonner";
import { installGlobalAudioUnlocker } from "@/lib/captain-audio";
import { isAndroidCaptainRuntime } from "@/lib/captain-device-opt";
import { useRiderContext } from "@/context/RiderContext";

function AndroidOnlyCaptainNotice() {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-[#F9FAFC] px-4 py-8 text-[#0C0C0C] select-none">
      <div className="w-full max-w-md rounded-2xl border border-[#DDE5ED] bg-white p-7 text-center shadow-sm space-y-5">
        <div className="mx-auto flex size-12 items-center justify-center rounded-xl border border-[#BDE2CE] bg-[#E8F5EE] text-sm font-extrabold text-[#048A4C]">
          QP
        </div>
        <div className="space-y-2">
          <h1 className="text-xl font-bold tracking-tight text-[#0C0C0C]">
            QuickPress Captain is Android Only
          </h1>
          <p className="text-sm text-[#4B5563] leading-relaxed">
            Captain Web portal access is disabled. Please install the official QuickPress Captain Android APK to verify KYC, go online, and accept doorstep pickup trips.
          </p>
        </div>
        <a
          href="https://withquickpress.com/apks/QuickPress-Captain.apk"
          download="QuickPress-Captain.apk"
          className="inline-flex w-full items-center justify-center rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] px-5 py-3 text-sm font-semibold text-white transition-colors"
        >
          Download Captain Android APK →
        </a>
        <p className="text-xs text-[#666666]">
          Already installed? Open the QuickPress Captain app directly on your Android phone.
        </p>
      </div>
    </main>
  );
}

const PUBLIC_SSR_PATHS = ["/", "/auth", "/otp", "/language", "/onboarding", "/agreement/sign", "/support", "/help", "/suspended"];

function isPublicSsrRoute(pathname: string): boolean {
  const path = (pathname || "/").replace(/\/+$/, "") || "/";
  return PUBLIC_SSR_PATHS.some((p) => path === p || (p !== "/" && path.startsWith(p + "/")));
}

function RiderRouteGate({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const routerPathname = useRouterState({ select: (s) => s.location.pathname });
  const isLoading = useRouterState({ select: (s) => s.status === "pending" });
  const { session } = useRiderContext();
  const [hydrated, setHydrated] = useState(false);
  const redirectedRef = useState<{ path: string; target: string } | null>(null);

  useEffect(() => {
    setHydrated(true);
  }, []);

  const currentPath =
    hydrated && typeof window !== "undefined" ? window.location.pathname || routerPathname : routerPathname;
  const storedSession =
    hydrated && typeof window !== "undefined" ? readSession("rider") || readSession() : null;
  const effectiveSession = storedSession && storedSession.token ? (session || storedSession) : null;
  const redirectTarget = hydrated ? getRouteGateRedirect(currentPath, effectiveSession) : null;
  const awaitingClientGate = !hydrated && !isPublicSsrRoute(routerPathname);

  useEffect(() => {
    if (!hydrated || !redirectTarget || isLoading) return;
    if (redirectTarget === currentPath) return;
    const prev = redirectedRef[0];
    if (prev && prev.path === currentPath && prev.target === redirectTarget) return;
    redirectedRef[1]({ path: currentPath, target: redirectTarget });

    const id = window.setTimeout(() => {
      Promise.resolve(navigate({ to: redirectTarget, replace: true })).catch(() => {
        window.location.replace(redirectTarget);
      });
    }, 0);
    return () => window.clearTimeout(id);
  }, [hydrated, redirectTarget, isLoading, currentPath, navigate, redirectedRef]);

  if (awaitingClientGate || redirectTarget) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-white">
        <div className="size-7 animate-spin rounded-full border-2 border-[#00C853] border-t-transparent" />
      </div>
    );
  }

  return <>{children}</>;
}

class RiderRootErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || "Unexpected application error" };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[QuickPress Captain RootErrorBoundary]", error, info?.componentStack);
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-dvh items-center justify-center bg-white px-6 text-slate-900 select-none">
          <div className="max-w-sm w-full rounded-2xl bg-slate-50 border border-slate-200 p-6 text-center space-y-4 shadow-sm">
            <h1 className="text-lg font-black tracking-tight text-slate-950">QuickPress Captain Recovery</h1>
            <p className="text-xs text-slate-600">{this.state.message}</p>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="w-full rounded-xl bg-[#00C853] hover:bg-[#00B248] px-4 py-2.5 text-xs font-black text-white cursor-pointer"
              >
                Reload App
              </button>
              <button
                type="button"
                onClick={() => {
                  try {
                    window.localStorage.removeItem("qp_active_rider_order");
                    window.localStorage.removeItem("qp_cached_rider_orders_v1");
                  } catch { }
                  window.location.href = "/";
                }}
                className="w-full rounded-xl bg-slate-200 hover:bg-slate-300 px-4 py-2.5 text-xs font-bold text-slate-800 cursor-pointer"
              >
                Return to Start
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    setHydrated(true);
  }, []);

  const isAndroidRuntime = hydrated && isAndroidCaptainRuntime();

  useEffect(() => {
    if (!isAndroidRuntime) return;
    installGlobalAudioUnlocker();
    const onRestricted = () => {
      if (window.location.pathname !== "/suspended") {
        window.location.replace("/suspended");
      }
    };
    window.addEventListener("qp:account-restricted", onRestricted);
    import("@/api/core/firebase-messaging")
      .then((m) => m.syncNativeFcmToken())
      .catch(() => {});
    import("@/api/core/native-push").then((m) => m.initCapacitorPush("rider")).catch(() => {});
    return () => {
      window.removeEventListener("qp:account-restricted", onRestricted);
    };
  }, [isAndroidRuntime]);

  // Block normal desktop/mobile web browsers immediately once hydrated; SSR/initial render keeps APK index.html intact.
  if (hydrated && !isAndroidRuntime) {
    return <AndroidOnlyCaptainNotice />;
  }

  return (
    <RiderRootErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <LanguageProvider>
          <RiderProvider>
            <CapacitorBackHandler />
            <CaptainLanguageModal />
            <GlobalOrderDispatchListener />
            <RiderRouteGate>
              <Outlet />
            </RiderRouteGate>
            <Toaster />
          </RiderProvider>
        </LanguageProvider>
      </QueryClientProvider>
    </RiderRootErrorBoundary>
  );
}

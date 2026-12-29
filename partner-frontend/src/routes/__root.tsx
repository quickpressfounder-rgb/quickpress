import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { Component, useEffect, type ErrorInfo, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { reportLovableError } from "@/shared/lib/lovable-error-reporting";
import { configureSessionRole } from "../api/core/session-store";
import { initTheme } from "../lib/theme";
import { registerPartnerNavigationHook } from "../lib/merchant-device-opt";
import { PartnerProvider } from "../context/PartnerContext";
import { PartnerOrdersProvider } from "../context/PartnerOrdersContext";
import { PartnerServicesProvider } from "../context/PartnerServicesContext";
import { PartnerShopProvider } from "../context/PartnerShopContext";
import { LanguageProvider } from "../lib/i18n";
import { LanguageSelectionModal } from "../components/common/LanguageSelectionModal";
import { useBackNavigation } from "../hooks/useBackNavigation";

configureSessionRole("partner");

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

function ErrorComponent({ error, reset }: { error: unknown; reset: () => void }) {
  console.error(error);
  const errObj = error instanceof Error ? error : new Error(String(error));
  const router = useRouter();
  useEffect(() => {
    reportLovableError(errObj, { boundary: "tanstack_root_error_component" });
  }, [errObj]);

  const handleTryAgain = () => {
    try {
      window.sessionStorage.removeItem("quickpress.session.partner");
    } catch {}
    router.invalidate();
    reset();
  };

  const handleResetSession = () => {
    try {
      window.localStorage.removeItem("quickpress.session.partner");
      window.sessionStorage.removeItem("quickpress.session.partner");
      window.localStorage.removeItem("quickpress.session");
      window.sessionStorage.removeItem("quickpress.session");
    } catch {}
    window.location.href = "/auth";
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        {errObj.message ? (
          <p className="mt-2 text-xs font-mono text-rose-600 bg-rose-50 p-2 rounded-lg border border-rose-100 max-h-24 overflow-auto text-left">
            {errObj.message}
          </p>
        ) : null}
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={handleTryAgain}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 cursor-pointer"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
          <button
            type="button"
            onClick={handleResetSession}
            className="w-full mt-2 inline-flex items-center justify-center rounded-md border border-rose-200 bg-rose-50 px-4 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 transition-colors cursor-pointer"
          >
            Reset Session & Re-login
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
      { title: "QuickPress Partner — Store Console" },
      {
        name: "description",
        content: "Manage QuickPress orders, services, earnings and payouts from one partner console.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: appCss,
      },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&display=swap",
      },
      { rel: "icon", href: "/favicon.ico", type: "image/x-icon" },
      { rel: "icon", href: "/favicon.png", type: "image/png" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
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
  const envApiBase =
    (typeof process !== "undefined" && process.env?.["VITE_API_BASE_URL"]) ||
    (typeof import.meta !== "undefined" && import.meta.env?.["VITE_API_BASE_URL"]) ||
    "https://api.withquickpress.com";

  return (
    <html lang="en" className="bg-background text-foreground" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `
              window.__QUICKPRESS_CONFIG__ = { API_BASE_URL: '${envApiBase}' };
              (function() {
                if (window.__qp_fetch_patched) return;
                window.__qp_fetch_patched = true;
                var _origFetch = window.fetch;
                var _base = '${envApiBase}';
                window.fetch = function(input, init) {
                  if (typeof input === 'string') {
                    input = input.replace(/quickpress-api-production(-3292)?\\.up\\.railway\\.app/g, 'api.withquickpress.com');
                    if (input.startsWith('/api/')) { input = _base + input; }
                  } else if (input && input.url) {
                    try {
                      var newUrl = input.url.replace(/quickpress-api-production(-3292)?\\.up\\.railway\\.app/g, 'api.withquickpress.com');
                      if (newUrl.startsWith('/api/')) { newUrl = _base + newUrl; }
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
        className="min-h-screen bg-background text-foreground antialiased selection:bg-primary/20 overflow-x-clip w-full max-w-full"
        suppressHydrationWarning
      >
        <div className="min-h-dvh bg-white relative overflow-x-clip w-full max-w-full">
          {children}
        </div>
        <Scripts />
      </body>
    </html>
  );
}

class PartnerRootErrorBoundary extends Component<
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
    console.error("[QuickPress Partner ErrorBoundary]", error, info?.componentStack);
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-dvh items-center justify-center bg-[#0A192F] px-6 text-white">
          <div className="max-w-sm w-full rounded-2xl bg-white/10 border border-white/15 p-6 text-center space-y-4">
            <h1 className="text-lg font-bold tracking-tight">QuickPress Partner Recovery</h1>
            <p className="text-xs text-white/75">{this.state.message}</p>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="w-full rounded-xl bg-emerald-500 hover:bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white cursor-pointer"
              >
                Reload App
              </button>
              <button
                type="button"
                onClick={() => {
                  try {
                    window.localStorage.removeItem("quickpress.session.partner");
                    window.sessionStorage.removeItem("quickpress.session.partner");
                    window.localStorage.removeItem("quickpress.session");
                  } catch {}
                  window.location.href = "/auth";
                }}
                className="w-full rounded-xl bg-white/10 hover:bg-white/20 px-4 py-2.5 text-xs font-semibold text-white cursor-pointer"
              >
                Reset Session &amp; Login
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
  const router = useRouter();

  // Initialize theme runtime (strictly defaults to light)
  useEffect(() => {
    return initTheme();
  }, []);

  // Register smooth SPA navigation hook for background alerts, pushes, and Android intents
  useEffect(() => {
    return registerPartnerNavigationHook((toRoute) => {
      try {
        void router.navigate({ to: toRoute as any });
      } catch {
        if (typeof window !== "undefined") {
          window.history.pushState({}, "", toRoute);
          window.dispatchEvent(new PopStateEvent("popstate"));
        }
      }
    });
  }, [router]);

  // Immediately lock onto /suspended notice page when backend returns 403 ACCOUNT_RESTRICTED
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onRestricted = () => {
      if (window.location.pathname !== "/suspended") {
        void router.navigate({ to: "/suspended", replace: true });
      }
    };
    window.addEventListener("qp:account-restricted", onRestricted);
    return () => window.removeEventListener("qp:account-restricted", onRestricted);
  }, [router]);

  // Handles Android hardware back button and swipe back gestures gracefully step-by-step
  useBackNavigation();

  useEffect(() => {
    import("@/api/core/onesignal").then((m) => m.initOneSignal()).catch(() => {});
    import("@/api/core/firebase-messaging").then((m) => {
      m.requestPushNotificationPermission();
      m.setupForegroundMessageListener();
    }).catch(() => {});
    import("@/api/core/native-push").then((m) => m.initCapacitorPush("partner")).catch(() => {});
  }, []);

  return (
    <PartnerRootErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <LanguageProvider>
          <PartnerProvider>
            <PartnerOrdersProvider>
              <PartnerServicesProvider>
                <PartnerShopProvider>
                  {/* Global Language Selection Onboarding Screen */}
                  <LanguageSelectionModal />
                  {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
                  <Outlet />
                </PartnerShopProvider>
              </PartnerServicesProvider>
            </PartnerOrdersProvider>
          </PartnerProvider>
        </LanguageProvider>
      </QueryClientProvider>
    </PartnerRootErrorBoundary>
  );
}

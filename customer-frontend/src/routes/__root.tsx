import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import "../styles.css";
import { PageTransition } from "@/components/motion/PageTransition";
import { PullToRefresh } from "@/components/motion/PullToRefresh";
import { RippleLayer } from "@/components/motion/RippleLayer";
import { NotificationManager } from "@/components/notifications/NotificationManager";
import { NamePromptModal } from "@/components/profile/NamePromptModal";
import { reportLovableError } from "@/shared/lib/lovable-error-reporting";
import { initTheme } from "@/lib/theme";
import { useBackNavigation } from "@/hooks/useBackNavigation";
import { Toaster } from "@/shared/ui/sonner";
import { startCustomerAutoRefresh } from "@/api/customer/auth-api";

// Permanently intercept and gracefully suppress benign React SSR hydration mismatch notices (#418, #423, #425)
if (typeof window !== "undefined") {
  const isBenign = (str: string) =>
    str.includes("418") ||
    str.includes("423") ||
    str.includes("425") ||
    str.includes("Hydration failed") ||
    str.includes("hydration") ||
    str.includes("Minified React error #418") ||
    str.includes("reading 'Oe'") ||
    str.includes("OneSignal");

  const origConsoleError = console.error.bind(console);
  console.error = (...args: any[]) => {
    const combined = args.map((a) => (a !== undefined && a !== null ? String(a) : "")).join(" ");
    if (isBenign(combined)) return;
    origConsoleError(...args);
  };

  const origConsoleWarn = console.warn.bind(console);
  console.warn = (...args: any[]) => {
    const combined = args.map((a) => (a !== undefined && a !== null ? String(a) : "")).join(" ");
    if (isBenign(combined)) return;
    origConsoleWarn(...args);
  };

  window.addEventListener(
    "error",
    (event) => {
      const msg = event?.message || "";
      if (isBenign(msg)) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    },
    true,
  );

  window.addEventListener(
    "unhandledrejection",
    (event) => {
      const reason = String(event?.reason || "");
      if (isBenign(reason)) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    },
    true,
  );
}


function isCustomerChunkError(msg: string): boolean {
  const lower = msg.toLowerCase();
  return (
    lower.includes("failed to fetch dynamically imported module") ||
    lower.includes("error loading dynamically imported module") ||
    lower.includes("loading chunk") ||
    lower.includes("importing a module script failed")
  );
}

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F9FAFC] px-4">
      <div className="w-full max-w-md rounded-2xl border border-[#DDE5ED] bg-white p-8 text-center shadow-sm">
        <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-base font-extrabold text-[#048A4C]">
          QP
        </div>
        <h1 className="text-xl font-bold text-[#0C0C0C]">We couldn't find this page</h1>
        <p className="mt-2 text-sm text-[#4A5568]">
          The page you're looking for doesn't exist or may have moved. Your account and orders are completely safe.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2.5">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-xl bg-[#05AC5F] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#048A4C]"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: { error: unknown; reset: () => void }) {
  const router = useRouter();
  useEffect(() => {
    const errObj = error instanceof Error ? error : new Error(String(error));
    console.error("[QuickPress Customer ErrorBoundary]", errObj);
    reportLovableError(errObj, { boundary: "tanstack_root_error_component" });

    if (typeof window !== "undefined" && isCustomerChunkError(errObj.message)) {
      const now = Date.now();
      const last = Number(sessionStorage.getItem("__qp_cust_reload_ts") || "0");
      if (now - last > 15000) {
        sessionStorage.setItem("__qp_cust_reload_ts", String(now));
        window.location.reload();
      }
    }
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F9FAFC] px-4">
      <div className="w-full max-w-md rounded-2xl border border-[#DDE5ED] bg-white p-8 text-center shadow-sm">
        <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-base font-extrabold text-[#048A4C]">
          QP
        </div>
        <h1 className="text-xl font-bold tracking-tight text-[#0C0C0C]">
          This screen took a quick pause
        </h1>
        <p className="mt-2 text-sm text-[#4A5568]">
          Something temporary got in the way. Your orders, cart, and wallet balance are safe — try again or return home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-xl bg-[#05AC5F] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#048A4C] cursor-pointer"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-xl border border-[#DDE5ED] bg-white px-5 py-2.5 text-sm font-semibold text-[#0C0C0C] transition-colors hover:bg-[#F9FAFC]"
          >
            Go home
          </a>
        </div>
        <p className="mt-5 border-t border-[#EDF2F7] pt-4 text-xs text-[#64748B]">
          Need help? Reach us at{" "}
          <a href="mailto:official.quickpress@gmail.com" className="font-semibold text-[#048A4C]">
            official.quickpress@gmail.com
          </a>
        </p>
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
        content: "width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover",
      },
      { name: "referrer", content: "strict-origin-when-cross-origin" },
      { title: "QuickPress — Premium Doorstep Laundry & Dry Cleaning" },
      {
        name: "description",
        content: "QuickPress: India's hyper-local laundry marketplace connecting you with vetted laundromat partners for 15-minute express pickup, steam ironing, dry cleaning, and 24h delivery.",
      },
      {
        name: "keywords",
        content: "laundry service near me, dry cleaners near me, online laundry pickup, steam iron near me, wash and fold per kg, shoe dry cleaning, QuickPress",
      },
      { name: "robots", content: "index, follow, max-image-preview:large, max-snippet:-1" },
      { name: "msvalidate.01", content: "ADB434C5B391FA33A6AEAB9CC8939323" },
      { property: "og:type", content: "website" },
      { property: "og:site_name", content: "QuickPress" },
      { property: "og:image", content: "https://withquickpress.com/og-image.jpg" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:image", content: "https://withquickpress.com/og-image.jpg" },
    ],
    links: [
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&display=swap",
      },
      { rel: "icon", href: "/favicon.png", type: "image/png" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png", sizes: "180x180" },
      { rel: "canonical", href: "https://withquickpress.com/" },
    ],
  }),

  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  const envApiBase = (
    (typeof import.meta !== "undefined" &&
      ((import.meta as any).env?.VITE_API_BASE_URL || (import.meta as any).env?.VITE_API_URL)) ||
    ""
  ).replace(/\/+$/, "");

  return (
    <html lang="en" className="bg-white" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `
              (function() {
                var _base = (window.__QUICKPRESS_CONFIG__ && window.__QUICKPRESS_CONFIG__.API_BASE_URL) || '${envApiBase}';
                window.__QUICKPRESS_CONFIG__ = { API_BASE_URL: _base };
                if (window.__qp_fetch_patched) return;
                window.__qp_fetch_patched = true;
                var _origFetch = window.fetch;
                window.fetch = function(input, init) {
                  if (typeof input === 'string') {
                    if (_base) {
                      var hostOnly = _base.replace(/^https?:\\/\\//, '');
                      input = input.replace(/quickpress-api-production-3292\\.up\\.railway\\.app/g, hostOnly);
                    }
                    if (input.startsWith('/api/') && _base) { input = _base + input; }
                  } else if (input && input.url) {
                    try {
                      var newUrl = input.url;
                      if (_base) {
                        var hostOnly = _base.replace(/^https?:\\/\\//, '');
                        newUrl = newUrl.replace(/quickpress-api-production-3292\\.up\\.railway\\.app/g, hostOnly);
                      }
                      if (newUrl.startsWith('/api/') && _base) { newUrl = _base + newUrl; }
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
      <body className="min-h-screen bg-white text-foreground antialiased selection:bg-primary/20" suppressHydrationWarning>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const router = useRouter();

  // Redirect any active view to /account-restricted immediately when backend returns 403 ACCOUNT_RESTRICTED
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onRestricted = () => {
      if (window.location.pathname !== "/account-restricted") {
        void router.navigate({ to: "/account-restricted", replace: true });
      }
    };
    window.addEventListener("qp:account-restricted", onRestricted);
    return () => window.removeEventListener("qp:account-restricted", onRestricted);
  }, [router]);

  // Handles Android hardware back button and swipe back gestures gracefully step-by-step
  useBackNavigation();

  // Token refresh: keeps the customer access token continuously valid while the app stays open across all routes
  useEffect(() => {
    if (typeof window === "undefined") return;
    return startCustomerAutoRefresh();
  }, []);

  // Direct device permissions prompt on initial app startup:
  // Immediately invokes native device OS popups for Notification & Location without any extra screen/modal
  useEffect(() => {
    if (typeof window === "undefined") return;
    import("@/lib/notifications")
      .then((m) => m.requestStartupDevicePermissions())
      .catch((err) => console.warn("[StartupPermissions] Initialization notice:", err));
  }, []);

  // Native Capacitor Push Notifications Initialization (APNs on iOS, FCM on Android)
  useEffect(() => {
    if (typeof window === "undefined") return;
    import("@/api/core/native-push")
      .then((m) => m.initCapacitorPush("customer"))
      .catch(() => {});
  }, []);

  // Native Deep Linking Listener (e.g. from Standee QR scan, WhatsApp share link, or Universal link)
  useEffect(() => {
    if (typeof window === "undefined") return;
    let removeListener: (() => void) | undefined;

    import("@capacitor/app")
      .then(({ App }) => {
        return App.addListener("appUrlOpen", (event) => {
          if (!event?.url) return;
          try {
            const rawUrl = event.url;
            const match =
              rawUrl.match(/(?:store|partner)\/([a-zA-Z0-9_-]+)/i) ||
              rawUrl.match(/[?&]partner(?:Id)?=([a-zA-Z0-9_-]+)/i);
            if (match && match[1]) {
              const partnerId = decodeURIComponent(match[1]);
              void router.navigate({
                to: "/partner/$partnerId",
                params: { partnerId },
              });
            }
          } catch (e) {
            console.warn("Deep link parse error:", e);
          }
        });
      })
      .then((handle) => {
        if (handle) {
          removeListener = () => {
            void handle.remove();
          };
        }
      })
      .catch(() => undefined);

    return () => {
      if (removeListener) removeListener();
    };
  }, [router]);

  // Applies the stored Light / Dark / System choice and follows the OS live.
  useEffect(() => initTheme(), []);

  // OneSignal Push Notification Engine initialization
  useEffect(() => {
    import("@/api/core/onesignal").then((m) => m.initOneSignal()).catch(() => {});
  }, []);

  // Google Translate runtime engine initialization for full app translation
  useEffect(() => {
    if (typeof window === "undefined") return;

    (window as any).googleTranslateElementInit = () => {
      try {
        if ((window as any).google?.translate?.TranslateElement) {
          new (window as any).google.translate.TranslateElement(
            {
              pageLanguage: "en",
              includedLanguages: "en,hi,pa,mr,gu,bn,te,ta,kn,ur",
              autoDisplay: false,
              layout: (window as any).google.translate.TranslateElement.InlineLayout.SIMPLE,
            },
            "google_translate_element"
          );
        }
      } catch (err) {
        console.warn("Google translate initialization:", err);
      }
    };

    if (!document.getElementById("google-translate-script")) {
      const script = document.createElement("script");
      script.id = "google-translate-script";
      script.src = "//translate.google.com/translate_a/element.js?cb=googleTranslateElementInit";
      script.async = true;
      document.body.appendChild(script);
    }
  }, []);

  // Sabse zyada use hone wale pages ko idle time me pre-load — navigation instant lage.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const token =
      localStorage.getItem("qp_access_token") ||
      sessionStorage.getItem("qp_access_token");
    // Only preload protected routes if authenticated to avoid 401 unauthorized errors
    const paths = token
      ? ["/history", "/checkout", "/search", "/offers"]
      : ["/search", "/offers"];

    const idle =
      (window as unknown as { requestIdleCallback?: (cb: () => void) => number })
        .requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 1500));

    idle(() => {
      paths.forEach((to, idx) => {
        setTimeout(() => {
          void router.preloadRoute({ to }).catch(() => undefined);
        }, idx * 200);
      });
    });
  }, [router]);

  return (
    <QueryClientProvider client={queryClient}>
      {/* Hidden container for Google Translate engine */}
      <div id="google_translate_element" className="hidden" aria-hidden="true" />
      {/* Premium interaction layers — presentation only, no routing/data changes. */}
      <RippleLayer />
      <PullToRefresh />
      <NotificationManager />
      <NamePromptModal />
      <PageTransition>
        {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
        <Outlet />
      </PageTransition>
      <Toaster />
    </QueryClientProvider>
  );
}



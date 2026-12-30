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
import { authenticateCloudflareZeroTrust, startAdminAutoRefresh, ZeroTrustAccessError } from "@/api/auth";
import { ZeroTrustAccessScreen } from "@/components/auth/ZeroTrustAccessScreen";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F9FAFC] px-4">
      <div className="w-full max-w-md rounded-2xl border border-[#DDE5ED] bg-white p-8 text-center shadow-sm">
        <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-base font-extrabold text-[#048A4C]">
          QP
        </div>
        <h1 className="text-xl font-bold text-[#0C0C0C]">We couldn't find this page</h1>
        <p className="mt-2 text-sm text-[#4A5568]">
          The requested console section doesn't exist or may have moved.
        </p>
        <div className="mt-6">
          <Link
            to="/dashboard"
            className="inline-flex items-center justify-center rounded-xl bg-[#05AC5F] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#048A4C]"
          >
            Go to Dashboard
          </Link>
        </div>
      </div>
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
  const isZeroTrustObj = error instanceof ZeroTrustAccessError;
  const isAuthError =
    !chunkErr &&
    (isZeroTrustObj ||
      errorMsg.includes("Cloudflare") ||
      errorMsg.includes("perimeter") ||
      errorMsg.includes("headers") ||
      errorMsg.includes("Zero Trust") ||
      errorMsg.includes("Staff Directory") ||
      errorMsg.includes("enrolled") ||
      errorMsg.includes("suspended") ||
      errorMsg.includes("Access Denied"));

  if (isAuthError) {
    const ztErr = error as Partial<ZeroTrustAccessError>;
    return (
      <ZeroTrustAccessScreen
        status={typeof ztErr?.status === "number" ? ztErr.status : 403}
        message={errorMessageProp || "Cloudflare Zero Trust verification required."}
        verifiedEmail={typeof ztErr?.verifiedEmail === "string" ? ztErr.verifiedEmail : null}
        onRetry={async (devEmail) => {
          await authenticateCloudflareZeroTrust(devEmail);
          reset();
          await router.invalidate();
        }}
      />
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-zinc-50 px-4 text-zinc-900">
      <div className="max-w-md w-full text-center p-8 bg-white rounded-3xl border border-zinc-200 shadow-xl">
        <div className="size-12 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center mx-auto mb-4 font-black text-xl shadow-2xs">
          QP
        </div>
        <h1 className="text-xl font-black tracking-tight text-zinc-950">
          {chunkErr ? "Updating QuickPress Admin..." : "Something went wrong"}
        </h1>

        <p className="mt-2 text-xs text-zinc-600 break-words">
          {chunkErr
            ? "A newer version of the console was deployed. Click below to load the latest console."
            : "An unexpected issue occurred while loading this view. Retry or reload the console."}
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

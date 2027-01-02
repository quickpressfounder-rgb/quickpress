import { createFileRoute, useNavigate, useRouter } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { readSession } from "../api/core/session-store";
import { resolvePostAuthDestination } from "../lib/auth-guard";
import { isAndroidCaptainRuntime } from "../lib/captain-device-opt";
import captainLogo from "../assets/quickpress-captain-hd-logo.png";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "QuickPress Captain" },
      {
        name: "description",
        content: "QuickPress Captain — Delivery Partner App",
      },
    ],
  }),
  component: RiderSplashScreen,
});

function RiderSplashScreen() {
  const navigate = useNavigate();
  const router = useRouter();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    if (!isAndroidCaptainRuntime()) return;

    let cancelled = false;

    // Fast session detection
    let sess: any = readSession("rider") || readSession();
    if (!sess && typeof window !== "undefined") {
      try {
        const raw =
          window.localStorage.getItem("quickpress.session.rider") ||
          window.sessionStorage.getItem("quickpress.session.rider");
        if (raw) sess = JSON.parse(raw);
      } catch { }
    }

    let targetRoute = "/auth";
    if (sess && sess.token) {
      targetRoute = resolvePostAuthDestination(sess);
    } else if (resolvePostAuthDestination(null) === "/suspended") {
      targetRoute = "/suspended";
    } else {
      const hasSelectedLanguage =
        typeof window !== "undefined" && window.localStorage.getItem("qp_has_selected_language");
      if (!hasSelectedLanguage) {
        targetRoute = "/language";
      }
    }

    // Preload target route bundle immediately for zero-lag transition
    try {
      router.preloadRoute({ to: targetRoute as any });
    } catch { }

    // Ultra-snappy Zomato-style splash display (280ms) with hard fallback if router stalls
    const timer = setTimeout(() => {
      if (cancelled) return;
      Promise.resolve(navigate({ to: targetRoute as any, replace: true })).catch(() => {
        if (!cancelled) window.location.replace(targetRoute);
      });
    }, 280);

    const fallbackTimer = setTimeout(() => {
      if (cancelled) return;
      if (window.location.pathname === "/") {
        window.location.replace(targetRoute);
      }
    }, 1800);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      clearTimeout(fallbackTimer);
    };
  }, [navigate, router]);

  return (
    <main
      className="fixed inset-0 flex flex-col items-center justify-center bg-white select-none overflow-hidden z-50 pointer-events-none"
      style={{
        background: "linear-gradient(180deg, #ffffff 0%, #ffffff 60%, #f4f7fb 100%)",
      }}
    >
      <div
        className="flex items-center justify-center transition-all duration-300 ease-out -translate-y-4"
        style={{
          opacity: mounted ? 1 : 0,
          transform: mounted ? "scale(1)" : "scale(0.96)",
        }}
      >
        <img
          src={captainLogo}
          alt="QuickPress Captain"
          className="w-60 sm:w-72 max-w-[72vw] h-auto object-contain select-none pointer-events-none drop-shadow-2xs"
          loading="eager"
          decoding="async"
        />
      </div>

      {/* Editorial Delivery Fleet Footer */}
      <div
        className="absolute bottom-11 inset-x-0 flex flex-col items-center gap-2.5 transition-opacity duration-300"
        style={{ opacity: mounted ? 1 : 0 }}
      >
        <span className="h-[2.5px] w-8 rounded-full bg-[#F9D103]" />
        <p className="text-[10px] sm:text-[11px] font-bold uppercase tracking-[0.28em] text-zinc-800/80 select-none">
          DELIVERY FLEET
        </p>
      </div>
    </main>
  );
}

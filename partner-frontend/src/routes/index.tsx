import { createFileRoute, useNavigate, useRouter } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { readSession } from "../api/core/session-store";
import { restorePartnerSession } from "../api/partner/partner-auth-api";
import { partnerRoutes } from "../navigation/partner-routes";
import {
  isPartnerApproved,
  isPartnerOnboarded,
  isPartnerSuspended,
} from "../lib/auth-guard";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "QuickPress Partner" },
      {
        name: "description",
        content: "QuickPress Partner — Laundry & Garment Care Business Console",
      },
      { name: "theme-color", content: "#0055ff" },
    ],
  }),
  component: PartnerSplashScreen,
});

export function computeTargetRoute(sess: any): string {
  if (isPartnerSuspended(sess)) {
    return partnerRoutes.suspended;
  }
  let effectiveToken = sess?.token;
  let authSess: any = null;
  if (!effectiveToken && typeof window !== "undefined") {
    authSess = readSession("partner") || readSession();
    if (!authSess) {
      try {
        const raw =
          window.localStorage.getItem("quickpress.session.partner") ||
          window.sessionStorage.getItem("quickpress.session.partner") ||
          window.localStorage.getItem("quickpress.session") ||
          window.sessionStorage.getItem("quickpress.session");
        if (raw) authSess = JSON.parse(raw);
      } catch {}
    }
    effectiveToken = authSess?.token;
  }

  if (!effectiveToken && !sess?.partnerId && !sess?.phone) {
    return partnerRoutes.auth;
  }

  const merged = { ...authSess, ...sess, token: effectiveToken || sess?.token || authSess?.token };

  if (isPartnerSuspended(merged)) {
    return partnerRoutes.suspended;
  }
  if (!isPartnerOnboarded(merged)) {
    return partnerRoutes.registration;
  }
  if (!isPartnerApproved(merged)) {
    return partnerRoutes.registrationSubmitted;
  }
  return partnerRoutes.orders;
}

function PartnerSplashScreen() {
  const navigate = useNavigate();
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    setMounted(true);
    let cancelled = false;

    // Fast synchronous session check
    let sess: any = readSession("partner") || readSession();
    if (!sess && typeof window !== "undefined") {
      try {
        const raw =
          window.localStorage.getItem("quickpress.session.partner") ||
          window.sessionStorage.getItem("quickpress.session.partner") ||
          window.localStorage.getItem("quickpress.session") ||
          window.sessionStorage.getItem("quickpress.session");
        if (raw) sess = JSON.parse(raw);
      } catch {}
    }

    const initialTarget = computeTargetRoute(sess);

    // Preload target route bundle immediately for zero-lag transition
    try {
      router.preloadRoute({ to: initialTarget as any });
    } catch {}

    let didNavigate = false;
    const go = (target: string) => {
      if (cancelled || didNavigate) return;
      didNavigate = true;
      setClosing(true);
      // Navigate immediately after triggering exit fade so white canvas is never exposed mid-load
      navigate({ to: target as any, replace: true });
    };

    // Hard safety fallback so splash can NEVER hang on white screen under slow mobile networks
    const safetyTimer = setTimeout(() => {
      go(initialTarget);
    }, 2200);

    // Race network session validation against a fast 900ms cap; fall back to cached session if slower
    const restoreWithCap = Promise.race([
      restorePartnerSession().catch(() => sess),
      new Promise<any>((res) => setTimeout(() => res(sess), 900)),
    ]);

    Promise.all([
      restoreWithCap,
      new Promise((res) => setTimeout(res, 750)),
    ])
      .then(([restored]) => {
        const finalTarget = computeTargetRoute(restored || sess);
        go(finalTarget);
      })
      .catch(() => {
        go(initialTarget);
      });

    return () => {
      cancelled = true;
      clearTimeout(safetyTimer);
    };
  }, [navigate, router]);

  return (
    <main
      className="fixed inset-0 flex flex-col items-center justify-center bg-[#0055ff] select-none overflow-hidden z-50 transition-opacity duration-300 ease-out"
      style={{
        opacity: closing ? 0 : 1,
        background: "radial-gradient(circle at 50% 44%, #196eff 0%, #0055ff 55%, #0043d6 100%)",
      }}
    >
      <div
        className="flex flex-col items-center justify-center transition-all duration-500 ease-out px-4 text-center -translate-y-4"
        style={{
          opacity: mounted && !closing ? 1 : 0,
          transform: mounted && !closing ? "scale(1)" : "scale(0.96)",
        }}
      >
        {/* Official QuickPress Partner Lockup in Pure White on App Blue */}
        <img
          src="/quickpress-partner-white-transparent.png"
          alt="QuickPress Partner Onboarding"
          className="w-[248px] sm:w-[300px] h-auto object-contain select-none drop-shadow-xs"
        />
      </div>

      {/* Editorial Merchant Console Footer */}
      <div
        className="absolute bottom-11 inset-x-0 flex flex-col items-center gap-2.5 transition-opacity duration-500"
        style={{ opacity: mounted && !closing ? 1 : 0 }}
      >
        <span className="h-[2px] w-7 rounded-full bg-white/40" />
        <p className="text-[10px] sm:text-[11px] font-bold uppercase tracking-[0.28em] text-white/90 select-none">
          MERCHANT CONSOLE
        </p>
      </div>
    </main>
  );
}

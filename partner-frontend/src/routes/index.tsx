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
      }}
    >
      <div
        className="flex flex-col items-center justify-center transition-all duration-500 ease-out px-4 text-center"
        style={{
          opacity: mounted && !closing ? 1 : 0,
          transform: mounted && !closing ? "scale(1)" : "scale(0.96)",
        }}
      >
        {/* QuickPress Brand Name matching Image 2 */}
        <div className="flex items-center gap-0.5 justify-center">
          <span className="text-5xl sm:text-6xl md:text-7xl font-black tracking-tight text-white drop-shadow-md font-sans select-none">
            Quick
          </span>
          <span className="text-5xl sm:text-6xl md:text-7xl font-black tracking-tight text-[#10b981] drop-shadow-md font-sans select-none">
            Press
          </span>
        </div>

        {/* Clean Partner Subtitle with Divider Lines */}
        <div className="flex items-center gap-2.5 mt-3 sm:mt-4">
          <span className="h-[2px] w-6 bg-[#10b981]" />
          <p className="text-xs sm:text-sm font-black uppercase tracking-[0.25em] text-white/95 select-none">
            PARTNER ONBOARDING
          </p>
          <span className="h-[2px] w-6 bg-[#10b981]" />
        </div>
      </div>
    </main>
  );
}

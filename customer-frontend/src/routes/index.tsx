import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { restoreCustomerSession, startCustomerAutoRefresh } from "@/api/customer/auth-api";
import { readRestrictionNotice } from "@/api/core/account-restriction";
import { getAeoGeoScripts } from "@/shared/seo/AeoGeoSchemas";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "QuickPress | Best Laundry Service, Dry Cleaning & Doorstep Delivery" },
      {
        name: "description",
        content:
          "QuickPress connects households with vetted local laundromat partners for 15-minute express doorstep pickup, steam ironing, dry cleaning, and 24h delivery.",
      },
      {
        name: "keywords",
        content:
          "laundry service near me, dry cleaners near me, best laundry service Kasganj, online laundry pickup and delivery, steam iron near me, wash and fold per kg, shoe dry cleaning, saree dry clean, quickpress laundry",
      },
      { name: "robots", content: "index, follow, max-image-preview:large, max-snippet:-1" },
      { property: "og:type", content: "website" },
      { property: "og:site_name", content: "QuickPress" },
      { property: "og:url", content: "https://withquickpress.com/" },
      { property: "og:title", content: "QuickPress — Best Laundry & Dry Cleaning (Doorstep Pickup & Delivery)" },
      {
        property: "og:description",
        content: "On-demand laundry marketplace with 15-minute express pickup, live GPS captain tracking, and 24h delivery. Book online starting at ₹29!",
      },
      { property: "og:image", content: "https://withquickpress.com/og-image.jpg" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: "QuickPress | On-Demand Laundry & Garment Care" },
      {
        name: "twitter:description",
        content: "India's hyper-local laundry marketplace starting at ₹29. Fast pickup & doorstep delivery!",
      },
      { name: "twitter:image", content: "https://withquickpress.com/og-image.jpg" },
    ],
    links: [
      { rel: "canonical", href: "https://withquickpress.com/" },
    ],
    scripts: getAeoGeoScripts(),
  }),
  component: SplashScreen,
});

type InitResult = { loggedIn: boolean };

async function initializeApp(): Promise<InitResult> {
  // Check internet
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    await new Promise((resolve) => {
      window.addEventListener("online", resolve, { once: true });
    });
  }

  // Restore the remembered session: Firebase user + stored QuickPress JWT,
  // refreshing the access token when it has already expired.
  let loggedIn = false;
  try {
    loggedIn = (await restoreCustomerSession()) !== null;
  } catch {
    loggedIn = false;
  }

  return { loggedIn };
}

function SplashScreen() {
  const navigate = useNavigate();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const raf = requestAnimationFrame(() => setVisible(true));
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      initializeApp(),
      // Ultra-fast smooth entry
      new Promise((resolve) => setTimeout(resolve, 200)),
    ]).then(([{ loggedIn }]) => {
      if (cancelled) return;
      if (!loggedIn && readRestrictionNotice("customer")) {
        void navigate({ to: "/account-restricted", replace: true });
        return;
      }
      navigate({ to: loggedIn ? "/home" : "/login", replace: true });
    });
    return () => {
      cancelled = true;
    };
  }, [navigate]);

  return (
    <main className="fixed inset-0 z-50 flex min-h-dvh flex-col items-center justify-center overflow-hidden bg-[#F8CB46] px-6 select-none">
      <div
        className="flex flex-col items-center text-center transition-opacity duration-300"
        style={{ opacity: visible ? 1 : 0 }}
      >
        <img
          src="/quickpress-blinkit-logo-transparent.png"
          alt="QuickPress"
          className="w-[228px] sm:w-[272px] h-auto object-contain select-none pointer-events-none"
        />
        <p className="mt-2.5 text-[14px] sm:text-[15px] font-bold tracking-[-0.01em] text-[#1C1C1C] select-none">
          India’s last minute laundry app
        </p>
      </div>
    </main>
  );
}

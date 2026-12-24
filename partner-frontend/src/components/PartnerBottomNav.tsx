import { useNavigate, useRouter, useRouterState } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  BarChart2,
  Shirt,
  ShoppingBag,
  Store,
  Wallet,
} from "lucide-react";

import { partnerRoutes, type PartnerTabId } from "../navigation/partner-routes";
import { useLanguage } from "../lib/i18n";

interface NavTabItem {
  id: PartnerTabId;
  label: string;
  icon: typeof ShoppingBag;
  to: string;
}

const TABS: NavTabItem[] = [
  { id: "orders", label: "Orders", icon: ShoppingBag, to: partnerRoutes.orders },
  { id: "services", label: "Services", icon: Shirt, to: partnerRoutes.services },
  { id: "analytics", label: "Analytics", icon: BarChart2, to: partnerRoutes.analytics },
  { id: "earnings", label: "Wallet", icon: Wallet, to: partnerRoutes.earnings },
  { id: "profile", label: "Store", icon: Store, to: partnerRoutes.profile },
];

/**
 * Redesigned Icon-Only Floating Pill Partner Bottom Navbar:
 * - Zero text labels, zero badges, zero status dots
 * - Clean frosted white dock with Partner Royal Blue (#0055FF) active capsule
 * - Auto-hides on scroll down, reveals smoothly on scroll up
 */
export function PartnerBottomNav({ active }: { active: PartnerTabId }) {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const router = useRouter();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [mounted, setMounted] = useState(false);
  const [isVisible, setIsVisible] = useState(true);
  const lastScrollY = useRef(0);

  useEffect(() => {
    setMounted(true);

    let ticking = false;
    const handleScroll = () => {
      if (!ticking) {
        window.requestAnimationFrame(() => {
          const currentScrollY = window.scrollY;
          if (currentScrollY > lastScrollY.current + 8 && currentScrollY > 60) {
            setIsVisible(false);
          } else if (currentScrollY < lastScrollY.current - 6 || currentScrollY <= 20) {
            setIsVisible(true);
          }
          lastScrollY.current = currentScrollY;
          ticking = false;
        });
        ticking = true;
      }
    };

    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  const triggerHaptic = () => {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      try {
        navigator.vibrate(12);
      } catch {}
    }
  };

  const handleTabClick = (tab: NavTabItem) => {
    triggerHaptic();
    if (pathname === tab.to) {
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    void navigate({ to: tab.to });
  };

  const navContent = (
    <div
      className={`fixed inset-x-0 bottom-0 z-40 pointer-events-none px-3.5 pb-[max(0.75rem,calc(env(safe-area-inset-bottom,0px)+0.35rem))] transition-transform duration-300 ease-in-out md:hidden select-none ${
        isVisible ? "translate-y-0" : "translate-y-full"
      }`}
    >
      <nav
        aria-label="Partner Navigation"
        className="pointer-events-auto mx-auto grid w-full max-w-md grid-cols-5 gap-1 rounded-[24px] border border-zinc-200/90 bg-white/95 p-1.5 shadow-[0_10px_28px_-8px_rgba(15,23,42,0.14)] backdrop-blur-md"
      >
        {TABS.map((tab) => {
          const isActive =
            tab.id === active ||
            (tab.id === "orders" && (active === "orders" || pathname.startsWith("/orders"))) ||
            (tab.id === "services" && pathname.startsWith("/services")) ||
            (tab.id === "analytics" && pathname.startsWith("/analytics")) ||
            (tab.id === "earnings" && (pathname.startsWith("/earnings") || pathname.startsWith("/wallet"))) ||
            (tab.id === "profile" && (pathname.startsWith("/profile") || pathname.startsWith("/shop")));

          const Icon = tab.icon;
          const label = t(tab.label, tab.label);

          return (
            <button
              key={tab.id}
              type="button"
              data-tour={
                tab.id === "orders"
                  ? "partner-orders-nav"
                  : tab.id === "earnings"
                    ? "partner-wallet-nav"
                    : undefined
              }
              aria-label={label}
              title={label}
              onClick={() => handleTabClick(tab)}
              onPointerEnter={() => void router.preloadRoute({ to: tab.to }).catch(() => undefined)}
              className={`flex h-11 items-center justify-center rounded-[18px] transition-all duration-150 active:scale-95 focus:outline-hidden cursor-pointer ${
                isActive
                  ? "bg-[#0055FF] text-white shadow-[0_6px_16px_-4px_rgba(0,85,255,0.45)]"
                  : "text-zinc-500 hover:bg-zinc-100 hover:text-zinc-950"
              }`}
            >
              <Icon className={`size-[21px] ${isActive ? "stroke-[2.3]" : "stroke-[2]"}`} />
            </button>
          );
        })}
      </nav>
    </div>
  );

  return mounted ? createPortal(navContent, document.body) : navContent;
}

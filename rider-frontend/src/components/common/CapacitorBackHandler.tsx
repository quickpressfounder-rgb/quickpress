import { useEffect, useRef } from "react";
import { App as CapApp } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { useRouter } from "@tanstack/react-router";
import { toast } from "sonner";

/**
 * Handles Android hardware back button & MainActivity `qp:android-back` cleanly so that:
 * 1. Open modals/sheets/drawers close first on Back.
 * 2. Root & mandatory gate screens (/dashboard, /verification, /auth, /otp, /language,
 *    mandatory /permissions, /registration, /suspended, /) use double-tap back within 2s to exit,
 *    NEVER executing raw `window.history.back()` to slash splash or exit on single press.
 * 3. Operational tabs & sub-screens navigate 1 step back ONLY when safe in-app history exists,
 *    otherwise returning to `/dashboard`.
 */
export function CapacitorBackHandler() {
  const router = useRouter();
  const lastBackPressRef = useRef<number>(0);

  useEffect(() => {
    const canGoBackWithinApp = (): boolean => {
      try {
        if (typeof router.history?.canGoBack === "function" && !router.history.canGoBack()) {
          return false;
        }
        const tsrIdx = (window.history.state as { __TSR_index?: unknown } | null)?.__TSR_index;
        if (typeof tsrIdx === "number" && tsrIdx <= 0) {
          return false;
        }
        return window.history.length > 1;
      } catch {
        return false;
      }
    };

    const handleBack = (evt?: Event, capCanGoBack?: boolean) => {
      // 1. Close open modal / dialog / sheet / drawer first
      const openModal = document.querySelector(
        '[data-modal="map-picker"], [data-modal], [role="dialog"], [role="alertdialog"], [aria-modal="true"], .fixed.z-50 button[aria-label*="Close" i], .fixed.z-50 button[aria-label*="close" i]'
      );
      if (openModal) {
        if (evt) evt.preventDefault();
        const closeBtn = document.querySelector<HTMLButtonElement>(
          '[data-modal="map-picker"] button[aria-label*="close" i], [role="dialog"] button[aria-label*="close" i], [role="alertdialog"] button[aria-label*="close" i], .fixed.z-50 button[aria-label*="close" i]'
        );
        if (closeBtn) {
          closeBtn.click();
        } else {
          window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        }
        return;
      }

      const rawPath = (router.state.location.pathname || window.location.pathname || "/").trim();
      const currentPath = rawPath.length > 1 ? rawPath.replace(/\/+$/, "") : rawPath;
      const isManagePermissions =
        currentPath === "/permissions" &&
        typeof window !== "undefined" &&
        window.location.search.includes("manage=true");
      const hasChosenLanguage =
        typeof window !== "undefined" &&
        window.localStorage.getItem("qp_has_selected_language") === "true";

      // 2. Root & mandatory gate screens: double-back to exit, NEVER navigate back to splash/blank
      const isRootOrGateScreen =
        currentPath === "/" ||
        currentPath === "/dashboard" ||
        currentPath === "/auth" ||
        currentPath === "/otp" ||
        currentPath === "/verification" ||
        currentPath === "/registration" ||
        currentPath === "/suspended" ||
        (currentPath === "/permissions" && !isManagePermissions) ||
        (currentPath === "/language" && !hasChosenLanguage);

      if (isRootOrGateScreen) {
        if (evt) evt.preventDefault();
        const now = Date.now();
        if (now - lastBackPressRef.current < 2000) {
          void CapApp.exitApp();
        } else {
          lastBackPressRef.current = now;
          toast.info("Press back again to exit QuickPress Captain", {
            id: "rider-back-exit-toast",
            duration: 2000,
          });
        }
        return;
      }

      // 3. Operational tabs & sub-screens: step back safely within SPA history, or go to /dashboard
      if (evt) evt.preventDefault();
      if ((capCanGoBack ?? true) && canGoBackWithinApp()) {
        window.history.back();
      } else {
        void router.navigate({ to: "/dashboard", replace: true });
      }
    };

    const handleCustomBack = (e: Event) => {
      handleBack(e);
    };
    window.addEventListener("qp:android-back", handleCustomBack);

    let removeCapListener: (() => void) | undefined;
    if (Capacitor.isNativePlatform()) {
      CapApp.addListener("backButton", ({ canGoBack }) => {
        handleBack(undefined, canGoBack);
      })
        .then((handle) => {
          removeCapListener = () => {
            void handle.remove();
          };
        })
        .catch(() => undefined);
    }

    return () => {
      window.removeEventListener("qp:android-back", handleCustomBack);
      if (removeCapListener) removeCapListener();
    };
  }, [router]);

  return null;
}

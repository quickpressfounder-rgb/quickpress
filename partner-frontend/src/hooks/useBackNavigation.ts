import { App } from "@capacitor/app";
import { useRouter } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { toast } from "sonner";

/**
 * Universal Android Back Gesture & Hardware Back Button Handler.
 *
 * Rules:
 * 1. If any Modal / Sheet / Drawer is currently open → closes the modal first.
 * 2. If on a root/gate screen (/orders, /dashboard, /auth, /otp, mandatory /permissions, /registration-submitted, /suspended, /)
 *    → prompts "Press back again to exit" before closing the app on 2nd press within 2s.
 * 3. If on a sub-screen with valid in-app history → navigates 1 step back cleanly without leaving the app to about:blank.
 */
export function useBackNavigation() {
  const router = useRouter();
  const lastExitPress = useRef(0);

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

    const handleBackAction = (e?: Event) => {
      // 1. If any Modal / Sheet / Drawer / MapPicker is currently open → close the modal first
      const openModal = document.querySelector(
        '[data-modal="map-picker"], [data-modal], [role="dialog"], [role="alertdialog"], [aria-modal="true"], .fixed.z-50 button[aria-label*="Close" i], .fixed.z-50 button[aria-label*="close" i]'
      );
      if (openModal) {
        if (e) e.preventDefault();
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

      const rawPath = router.state.location.pathname || "/";
      const currentPath = rawPath.length > 1 ? rawPath.replace(/\/+$/, "") : rawPath;
      const isManagePermissions =
        currentPath === "/permissions" &&
        typeof window !== "undefined" &&
        window.location.search.includes("manage=true");

      // 2. Registration screen: handle internal step back or double-back exit, NEVER go back to /auth
      if (currentPath.startsWith("/registration") && currentPath !== "/registration-submitted") {
        const customEvt = new CustomEvent("qp:partner-registration-back", { cancelable: true });
        const handledInternally = !window.dispatchEvent(customEvt);
        if (handledInternally) {
          if (e) e.preventDefault();
          return;
        }

        const now = Date.now();
        if (now - lastExitPress.current < 2000) {
          if (e) e.preventDefault();
          void App.exitApp();
        } else {
          if (e) e.preventDefault();
          lastExitPress.current = now;
          toast("Press back again to exit", { id: "back-exit-toast", duration: 2000 });
        }
        return;
      }

      // 3. Root & blocking gate screens: double-tap back to exit (never bounce to "/" splash or exit on single press)
      const isRootOrGateScreen =
        currentPath === "/" ||
        currentPath === "/orders" ||
        currentPath === "/dashboard" ||
        currentPath === "/auth" ||
        currentPath === "/otp" ||
        currentPath === "/registration-submitted" ||
        currentPath === "/suspended" ||
        (currentPath === "/permissions" && !isManagePermissions);

      if (isRootOrGateScreen) {
        if (e) e.preventDefault();
        const now = Date.now();
        if (now - lastExitPress.current < 2000) {
          void App.exitApp();
        } else {
          lastExitPress.current = now;
          toast("Press back again to exit", { id: "back-exit-toast", duration: 2000 });
        }
        return;
      }

      // 4. Sub-screens: navigate 1 step back ONLY if in-app history exists; otherwise return safely to /orders
      if (e) e.preventDefault();
      if (canGoBackWithinApp()) {
        window.history.back();
      } else {
        void router.navigate({ to: "/orders", replace: true });
      }
    };

    // 1. Custom Webview back event (triggered from Android MainActivity)
    const handleCustomBack = (e: Event) => {
      handleBackAction(e);
    };

    window.addEventListener("qp:android-back", handleCustomBack);

    // 2. Capacitor Plugin listener
    let removeCapListener: (() => void) | undefined;
    App.addListener("backButton", () => {
      handleBackAction();
    })
      .then((handle) => {
        removeCapListener = () => {
          void handle.remove();
        };
      })
      .catch(() => undefined);

    return () => {
      window.removeEventListener("qp:android-back", handleCustomBack);
      if (removeCapListener) removeCapListener();
    };
  }, [router]);
}

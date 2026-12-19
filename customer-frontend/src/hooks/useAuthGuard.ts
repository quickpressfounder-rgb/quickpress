import { useEffect, useState } from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { readSession, readToken } from "@/api/core/session-store";
import type { AuthSession } from "@/shared/types";

export function useAuthGuard(options?: { allowGuest?: boolean }): {
  session: AuthSession | null;
  isAuthenticated: boolean;
  isLoading: boolean;
} {
  const navigate = useNavigate();
  const routerState = useRouterState();
  const [session, setSession] = useState<AuthSession | null>(() => readSession("customer"));
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    const current = readSession("customer");
    const token = readToken("customer");
    const isGuest =
      Boolean(options?.allowGuest) &&
      typeof window !== "undefined" &&
      localStorage.getItem("qp_guest_mode") === "1";

    if (current && token) {
      if (typeof window !== "undefined") {
        localStorage.removeItem("qp_guest_mode");
      }
      setSession(current);
    } else if (!isGuest) {
      const currentPath = routerState.location.pathname;
      void navigate({
        to: "/login",
        search: { redirect: currentPath } as any,
      });
    }
    setChecked(true);
  }, [navigate, routerState.location.pathname, options?.allowGuest]);

  return {
    session,
    isAuthenticated: Boolean(session && readToken("customer")),
    isLoading: !checked,
  };
}

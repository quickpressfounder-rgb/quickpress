import { createFileRoute, redirect } from "@tanstack/react-router";
import { readSession, sessionExpiresAt } from "../api/core/session-store";
import { getDefaultRouteForAccount } from "../lib/rbac";

export const Route = createFileRoute("/")({
  beforeLoad: () => {
    if (typeof window === "undefined") {
      throw redirect({ to: "/auth" as any });
    }
    const session = readSession("admin");
    const expiresAt = sessionExpiresAt("admin");
    const expired = typeof expiresAt === "number" && expiresAt <= Date.now();
    if (session?.token && !expired) {
      throw redirect({ to: getDefaultRouteForAccount(session.account) as any });
    }
    throw redirect({ to: "/auth" as any });
  },
  ssr: false,
  component: () => null,
});

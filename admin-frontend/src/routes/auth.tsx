import { createFileRoute, redirect } from "@tanstack/react-router";
import { readSession } from "../api/core/session-store";
import { getDefaultRouteForAccount } from "../lib/rbac";
import { adminRoutes } from "../navigation/admin-routes";

export const Route = createFileRoute("/auth")({
  beforeLoad: () => {
    const target =
      typeof window !== "undefined"
        ? getDefaultRouteForAccount(readSession("admin")?.account)
        : adminRoutes.dashboard;
    throw redirect({ to: target as any });
  },
  ssr: false,
  component: () => null,
});

import { createFileRoute, redirect } from "@tanstack/react-router";

import { CommunicationDeskWorkspace } from "../components/communications/CommunicationDeskWorkspace";
import { adminHead } from "../lib/head";
import {
  getCommunicationRoleMeta,
  VALID_COMMUNICATION_ROLES,
  type CommunicationRoleKey,
} from "../lib/communication-desks";
import { requireAdminSession } from "../lib/require-admin-session";

function resolveRole(raw?: string): CommunicationRoleKey {
  const low = String(raw || "customer").toLowerCase();
  if (low === "fleet") return "rider";
  if (VALID_COMMUNICATION_ROLES.has(low)) return low as CommunicationRoleKey;
  return "customer";
}

export const Route = createFileRoute("/notifications/$role/")({
  validateSearch: (search: Record<string, unknown>): { channel?: "message" | "email" } =>
    search["channel"] === "email"
      ? { channel: "email" }
      : search["channel"] === "message"
      ? { channel: "message" }
      : {},
  beforeLoad: ({ params }) => {
    requireAdminSession();
    const raw = String(params.role || "").toLowerCase();
    if (raw === "fleet") {
      throw redirect({
        to: "/notifications/$role",
        params: { role: "rider" },
      });
    }
    if (!VALID_COMMUNICATION_ROLES.has(raw)) {
      throw redirect({
        to: "/notifications/$role",
        params: { role: "customer" },
      });
    }
  },
  ssr: false,
  head: ({ params }) => {
    const meta = getCommunicationRoleMeta(params.role);
    return adminHead(meta.label, `Dedicated ${meta.shortLabel} messaging, email & tracker desk`);
  },
  component: CommunicationRoleRoutePage,
});

function CommunicationRoleRoutePage() {
  const { role } = Route.useParams();
  const search = Route.useSearch();
  return (
    <CommunicationDeskWorkspace
      role={resolveRole(role)}
      initialMode={search?.channel === "email" ? "email" : "message"}
    />
  );
}


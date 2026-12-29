import { createFileRoute, redirect } from "@tanstack/react-router";

import { CommunicationKpiWorkspace } from "../components/communications/CommunicationKpiWorkspace";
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

export const Route = createFileRoute("/notifications/$role/kpi/$kpiKey")({
  beforeLoad: async ({ params }) => {
    await requireAdminSession();
    const raw = String(params.role || "").toLowerCase();
    if (!VALID_COMMUNICATION_ROLES.has(raw) && raw !== "fleet") {
      throw redirect({
        to: "/notifications/$role",
        params: { role: "customer" },
      });
    }
  },
  ssr: false,
  head: ({ params }) => {
    const meta = getCommunicationRoleMeta(params.role);
    return adminHead(
      `${meta.shortLabel} Communication Metric`,
      `Role-scoped KPI breakdown for ${meta.shortLabel}`
    );
  },
  component: CommunicationRoleKpiPage,
});

function CommunicationRoleKpiPage() {
  const { role, kpiKey } = Route.useParams();
  return <CommunicationKpiWorkspace role={resolveRole(role)} kpiKey={kpiKey} />;
}


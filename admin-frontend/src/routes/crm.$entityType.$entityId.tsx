import { createFileRoute, useNavigate } from "@tanstack/react-router";

import { AdminShell } from "../components/AdminShell";
import { CrmDossierView } from "../components/crm/CrmDossierView";
import type { CrmEntityType } from "../api/crm";
import { adminHead } from "../lib/head";
import { requireAdminSession } from "../lib/require-admin-session";

export const Route = createFileRoute("/crm/$entityType/$entityId")({
  ssr: false,
  beforeLoad: () => requireAdminSession(),
  head: () =>
    adminHead(
      "CRM 360° Account Dossier",
      "Deep customer, store partner & delivery captain dossier with global profile sync."
    ),
  component: CrmEntityDossierPage,
});

function CrmEntityDossierPage() {
  const { entityType, entityId } = Route.useParams();
  const navigate = useNavigate();

  const safeType: CrmEntityType =
    entityType === "partner" || entityType === "rider" || entityType === "customer"
      ? entityType
      : "customer";

  const roleLabel =
    safeType === "partner"
      ? "Partner Store 360° Dossier"
      : safeType === "rider"
      ? "Delivery Captain 360° Dossier"
      : "Customer 360° Dossier";

  return (
    <AdminShell
      title={roleLabel}
      subtitle="Unified Profile, Financial Ledger, Support Tickets, KYC & Global Sync Editor"
    >
      <CrmDossierView
        entityType={safeType}
        entityId={entityId}
        onBack={() => void navigate({ to: "/crm" as any })}
      />
    </AdminShell>
  );
}


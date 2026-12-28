import { createFileRoute } from "@tanstack/react-router";

import { AdminShell } from "../components/AdminShell";
import { PartnerPayoutDetailView } from "../components/finance-v2/PartnerPayoutDetailView";
import { adminHead } from "../lib/head";
import { requireAdminSession } from "../lib/require-admin-session";

export const Route = createFileRoute("/finance-engine/partner/$partnerId")({
  ssr: false,
  beforeLoad: () => requireAdminSession(),
  head: () =>
    adminHead(
      "Partner Settlement 360°",
      "Partner Store 7-day rolling cycle status, order earnings, deductions, wallet & UTR disbursals"
    ),
  component: PartnerPayoutDetailRoute,
});

function PartnerPayoutDetailRoute() {
  const { partnerId } = Route.useParams();
  return (
    <AdminShell title="Partner Settlement 360°">
      <PartnerPayoutDetailView partnerId={partnerId} />
    </AdminShell>
  );
}


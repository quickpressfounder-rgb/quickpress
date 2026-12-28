import { createFileRoute } from "@tanstack/react-router";

import { AdminShell } from "../components/AdminShell";
import { RiderPayoutDetailView } from "../components/finance-v2/RiderPayoutDetailView";
import { adminHead } from "../lib/head";
import { requireAdminSession } from "../lib/require-admin-session";

export const Route = createFileRoute("/finance-engine/rider/$riderId")({
  ssr: false,
  beforeLoad: () => requireAdminSession(),
  head: () =>
    adminHead(
      "Captain Earnings & COD Custody",
      "Captain 1-day T+1 payout cycle, trip earnings, COD collections, verified deposits & UTR ledger"
    ),
  component: RiderPayoutDetailRoute,
});

function RiderPayoutDetailRoute() {
  const { riderId } = Route.useParams();
  return (
    <AdminShell title="Captain Finance 360°">
      <RiderPayoutDetailView riderId={riderId} />
    </AdminShell>
  );
}


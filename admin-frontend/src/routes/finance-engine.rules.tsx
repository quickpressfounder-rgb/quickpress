import { createFileRoute } from "@tanstack/react-router";

import { AdminShell } from "../components/AdminShell";
import { FreshFinanceRulesView } from "../components/finance-v2/FreshFinanceRulesView";
import { adminHead } from "../lib/head";
import { useStaffPermissions } from "../lib/rbac";
import { requireAdminSession } from "../lib/require-admin-session";

export const Route = createFileRoute("/finance-engine/rules")({
  ssr: false,
  beforeLoad: () => requireAdminSession(),
  head: () =>
    adminHead(
      "Finance Rules — Commercial & Payout Engine",
      "Customer MOV, Delivery Slabs, Commissions, 7d/1d Payout Cycles, COD Float, Incentives, Kit EMIs & Penalties"
    ),
  component: FinanceRulesRoutePage,
});

function FinanceRulesRoutePage() {
  const { canRead } = useStaffPermissions();

  return (
    <AdminShell title="Finance Rules">
      {canRead("finance-engine") ? (
        <FreshFinanceRulesView />
      ) : (
        <div className="rounded-lg border border-[#e5e5e5] bg-white p-8 text-center text-sm font-medium text-[#717680]">
          Access restricted. Finance read permission is required to view Finance Rules.
        </div>
      )}
    </AdminShell>
  );
}


import { createFileRoute } from "@tanstack/react-router";

import { AdminShell } from "../components/AdminShell";
import { TaxRulesView } from "../components/finance-v2/TaxRulesView";
import { adminHead } from "../lib/head";
import { useStaffPermissions } from "../lib/rbac";
import { requireAdminSession } from "../lib/require-admin-session";

export const Route = createFileRoute("/finance-engine/tax-rules")({
  ssr: false,
  beforeLoad: () => requireAdminSession(),
  head: () =>
    adminHead(
      "Tax Rules — Finance Engine",
      "Indian GST, Place of Supply (CGST/SGST vs IGST), SAC Overrides, Sec 52 TCS, Sec 194-O TDS & Credit Notes"
    ),
  component: TaxRulesRoutePage,
});

function TaxRulesRoutePage() {
  const { canRead } = useStaffPermissions();

  return (
    <AdminShell title="Tax Rules">
      {canRead("finance-engine") ? (
        <TaxRulesView />
      ) : (
        <div className="rounded-lg border border-[#e5e5e5] bg-white p-8 text-center text-sm font-medium text-[#717680]">
          Access restricted. Finance read permission is required to view Tax Rules.
        </div>
      )}
    </AdminShell>
  );
}


import { createFileRoute, useRouterState } from "@tanstack/react-router";

import { AdminShell } from "../components/AdminShell";
import { FinanceScopeDetailView } from "../components/finance-v2/FinanceScopeDetailView";
import type { FinanceV2Filters } from "../api/finance-v2";
import { adminHead } from "../lib/head";
import { requireAdminSession } from "../lib/require-admin-session";

export const Route = createFileRoute("/finance-engine/scope")({
  ssr: false,
  beforeLoad: () => requireAdminSession(),
  head: () =>
    adminHead(
      "Scoped Financial Breakdown",
      "Complete Area/PIN, City, or Day-Wise order audit, partners, captains, COD deposits & taxes"
    ),
  component: FinanceScopeRoutePage,
});

function FinanceScopeRoutePage() {
  const search = useRouterState({
    select: (s) => (s.location.search || {}) as Record<string, any>,
  });
  const initialFilters: Partial<FinanceV2Filters> = {
    timeframe: (search["timeframe"] as FinanceV2Filters["timeframe"]) || "all",
    dateFrom: (search["dateFrom"] as string) || "",
    dateTo: (search["dateTo"] as string) || "",
    city: (search["city"] as string) || "all",
    area: (search["area"] as string) || "all",
    pincode: (search["pincode"] as string) || "all",
    partnerTrack: (search["partnerTrack"] as FinanceV2Filters["partnerTrack"]) || "all",
    paymentMode: (search["paymentMode"] as FinanceV2Filters["paymentMode"]) || "all",
    partnerId: (search["partnerId"] as string) || "all",
    riderId: (search["riderId"] as string) || "all",
  };

  return (
    <AdminShell title="Scoped Finance Ledger">
      <FinanceScopeDetailView initialFilters={initialFilters} />
    </AdminShell>
  );
}


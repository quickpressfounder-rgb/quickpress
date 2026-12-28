import { createFileRoute, useRouterState } from "@tanstack/react-router";
import { AdminShell } from "../components/AdminShell";
import { requireAdminSession } from "../lib/require-admin-session";
import { adminHead } from "../lib/head";
import { KpiDetailPageView } from "../components/finance-v2/KpiDetailPageView";
import type { FinanceV2Filters } from "../api/finance-v2";

export const Route = createFileRoute("/finance-engine/$kpiKey")({
  ssr: false,
  beforeLoad: () => requireAdminSession(),
  head: () =>
    adminHead(
      "KPI Full Financial Breakdown",
      "End-to-end transaction ledger, city breakdown, day-wise breakdown, and category splits."
    ),
  component: FinanceKpiDetailRoutePage,
});

function FinanceKpiDetailRoutePage() {
  const { kpiKey } = Route.useParams();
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
    <AdminShell
      title="Finance KPI Breakdown"
      description="Dedicated layout-wise analytical view and reconciled audit trail."
    >
      <KpiDetailPageView kpiKey={kpiKey} initialFilters={initialFilters} />
    </AdminShell>
  );
}


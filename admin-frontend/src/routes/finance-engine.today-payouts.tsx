import { createFileRoute, useRouterState } from "@tanstack/react-router";

import { AdminShell } from "../components/AdminShell";
import { TodayPayoutsView } from "../components/finance-v2/TodayPayoutsView";
import type { FinanceV2Filters } from "../api/finance-v2";
import { adminHead } from "../lib/head";
import { requireAdminSession } from "../lib/require-admin-session";

export const Route = createFileRoute("/finance-engine/today-payouts")({
  ssr: false,
  beforeLoad: () => requireAdminSession(),
  head: () =>
    adminHead(
      "Today Payouts Queue",
      "Partners matured on 7-day cycle and Captains matured on 1-day T+1 cycle ready for UTR disbursal"
    ),
  component: TodayPayoutsRoutePage,
});

function TodayPayoutsRoutePage() {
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
  };

  return (
    <AdminShell title="Today Payouts">
      <TodayPayoutsView standalone initialFilters={initialFilters} />
    </AdminShell>
  );
}


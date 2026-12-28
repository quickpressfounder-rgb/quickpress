import { useEffect, useState } from "react";
import { createFileRoute, useNavigate, useRouterState } from "@tanstack/react-router";
import { CalendarCheck2, FileSpreadsheet, LayoutGrid, Receipt, Wallet } from "lucide-react";

import { AdminShell } from "../components/AdminShell";
import { requireAdminSession } from "../lib/require-admin-session";
import { adminHead } from "../lib/head";
import { OneViewCommandCenter } from "../components/finance-v2/OneViewCommandCenter";
import { TodayPayoutsView } from "../components/finance-v2/TodayPayoutsView";
import { PaisaAuditLedgerView } from "../components/finance-v2/PaisaAuditLedgerView";
import { PayoutsAndCashVaultView } from "../components/finance-v2/PayoutsAndCashVaultView";
import { FreshFinanceRulesView } from "../components/finance-v2/FreshFinanceRulesView";
import { TaxRulesView } from "../components/finance-v2/TaxRulesView";
import { ExpensesAndTaxView } from "../components/finance-v2/ExpensesAndTaxView";
import { useStaffPermissions } from "../lib/rbac";

type FinanceTab =
  | "overview"
  | "today-payouts"
  | "settlements"
  | "order-audit"
  | "tax-center"
  | "tax-rules"
  | "rules";

const PRIMARY_FIVE_TABS: Array<{ id: FinanceTab; label: string; icon: any }> = [
  { id: "overview", label: "One-View Position", icon: LayoutGrid },
  { id: "today-payouts", label: "Today Due", icon: CalendarCheck2 },
  { id: "settlements", label: "Payouts & Vault", icon: Wallet },
  { id: "order-audit", label: "Paisa Order Audit", icon: FileSpreadsheet },
  { id: "tax-center", label: "Expenses & Tax", icon: Receipt },
];

export const Route = createFileRoute("/finance-engine/")({
  ssr: false,
  beforeLoad: () => requireAdminSession(),
  head: () =>
    adminHead(
      "Finance Engine",
      "One-View Business Financial Position, Today Due, Paisa Order Audit, COD Vault, Tax & Finance Rules"
    ),
  component: FinanceEnginePage,
});

function resolveTab(raw?: string | null): FinanceTab {
  if (raw === "today-payouts" || raw === "today") return "today-payouts";
  if (raw === "order-audit" || raw === "audit" || raw === "ledger") return "order-audit";
  if (raw === "settlements" || raw === "payouts" || raw === "cod") return "settlements";
  if (raw === "tax-rules") return "tax-rules";
  if (raw === "rules") return "rules";
  if (raw === "tax-center" || raw === "expenses" || raw === "reports") return "tax-center";
  return "overview";
}

export function FinanceEnginePage() {
  const navigate = useNavigate();
  const { canRead } = useStaffPermissions();
  const search = useRouterState({ select: (s) => s.location.search as Record<string, any> });
  const tabParam = search?.["tab"] as string | undefined;
  const initialTab = resolveTab(
    tabParam ||
      (typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("tab") : null)
  );
  const [activeTab, setActiveTab] = useState<FinanceTab>(initialTab);

  useEffect(() => {
    setActiveTab(resolveTab(tabParam));
  }, [tabParam]);

  const handleSelectTab = (tab: FinanceTab) => {
    setActiveTab(tab);
    void navigate({ to: "/finance-engine", search: { tab } as any });
  };

  if (!canRead("finance-engine")) {
    return (
      <AdminShell title="Finance Engine">
        <div className="rounded-lg border border-[#e5e5e5] bg-white p-8 text-center text-sm font-medium text-[#717680]">
          Access restricted. Finance read permission is required to view this console.
        </div>
      </AdminShell>
    );
  }

  return (
    <AdminShell title="Finance Engine">
      <div className="space-y-4">
        {/* Uniform 5-Column Equal-Size Main Tab Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          {PRIMARY_FIVE_TABS.map((tab) => {
            const Icon = tab.icon;
            const active =
              activeTab === tab.id ||
              (tab.id === "tax-center" &&
                (activeTab === "rules" || activeTab === "tax-rules"));
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleSelectTab(tab.id)}
                className={`h-10 w-full inline-flex items-center justify-center gap-2 rounded-lg border px-3 text-xs font-semibold transition-colors cursor-pointer ${
                  active
                    ? "border-[#286cf0] bg-[#286cf0] text-white"
                    : "border-[#e5e5e5] bg-white text-[#171717] hover:border-[#d5d7da] hover:bg-[#fafafa]"
                }`}
              >
                <Icon className="size-3.5 shrink-0" />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </div>

        {(activeTab === "tax-center" || activeTab === "rules" || activeTab === "tax-rules") && (
          <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-0.5">
            <button
              type="button"
              onClick={() => handleSelectTab("tax-center")}
              className={`h-7 rounded-md px-3 text-xs font-semibold cursor-pointer ${
                activeTab === "tax-center"
                  ? "bg-white text-[#286cf0] shadow-xs border border-[#e5e5e5]"
                  : "text-[#717680] hover:text-[#171717]"
              }`}
            >
              Expenses &amp; Tax Ledger
            </button>
            <button
              type="button"
              onClick={() => void navigate({ to: "/finance-engine/tax-rules" as any })}
              className={`h-7 rounded-md px-3 text-xs font-semibold cursor-pointer ${
                activeTab === "tax-rules"
                  ? "bg-white text-[#286cf0] shadow-xs border border-[#e5e5e5]"
                  : "text-[#717680] hover:text-[#171717]"
              }`}
            >
              Tax Rules
            </button>
            <button
              type="button"
              onClick={() => void navigate({ to: "/finance-engine/rules" as any })}
              className={`h-7 rounded-md px-3 text-xs font-semibold cursor-pointer ${
                activeTab === "rules"
                  ? "bg-white text-[#286cf0] shadow-xs border border-[#e5e5e5]"
                  : "text-[#717680] hover:text-[#171717]"
              }`}
            >
              Finance Rules
            </button>
          </div>
        )}

        {/* Active View */}
        {activeTab === "overview" && <OneViewCommandCenter />}
        {activeTab === "today-payouts" && <TodayPayoutsView />}
        {activeTab === "settlements" && <PayoutsAndCashVaultView />}
        {activeTab === "order-audit" && <PaisaAuditLedgerView />}
        {activeTab === "tax-center" && <ExpensesAndTaxView />}
        {activeTab === "tax-rules" && <TaxRulesView />}
        {activeTab === "rules" && <FreshFinanceRulesView />}
      </div>
    </AdminShell>
  );
}

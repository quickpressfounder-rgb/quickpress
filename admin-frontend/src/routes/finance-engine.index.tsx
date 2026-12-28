import { useEffect, useState } from "react";
import { createFileRoute, useNavigate, useRouterState } from "@tanstack/react-router";
import { FileSpreadsheet, LayoutGrid, Receipt, Sliders, Wallet } from "lucide-react";

import { AdminShell } from "../components/AdminShell";
import { requireAdminSession } from "../lib/require-admin-session";
import { adminHead } from "../lib/head";
import { OneViewCommandCenter } from "../components/finance-v2/OneViewCommandCenter";
import { PaisaAuditLedgerView } from "../components/finance-v2/PaisaAuditLedgerView";
import { PayoutsAndCashVaultView } from "../components/finance-v2/PayoutsAndCashVaultView";
import { FreshFinanceRulesView } from "../components/finance-v2/FreshFinanceRulesView";
import { ExpensesAndTaxView } from "../components/finance-v2/ExpensesAndTaxView";
import { useStaffPermissions } from "../lib/rbac";

type FinanceTab = "overview" | "order-audit" | "settlements" | "rules" | "tax-center";

const FINANCE_TABS: Array<{ id: FinanceTab; label: string; icon: any }> = [
  { id: "overview", label: "One-View Position", icon: LayoutGrid },
  { id: "order-audit", label: "Paisa Order Audit", icon: FileSpreadsheet },
  { id: "settlements", label: "Payouts & Cash Vault", icon: Wallet },
  { id: "rules", label: "Fresh Finance Rules", icon: Sliders },
  { id: "tax-center", label: "Expenses & Tax", icon: Receipt },
];

export const Route = createFileRoute("/finance-engine/")({
  ssr: false,
  beforeLoad: () => requireAdminSession(),
  head: () =>
    adminHead(
      "Finance Engine",
      "One-View Business Financial Position, Paisa Order Audit, Payouts, Rules & Tax"
    ),
  component: FinanceEnginePage,
});

function resolveTab(raw?: string | null): FinanceTab {
  if (raw === "order-audit" || raw === "audit" || raw === "ledger") return "order-audit";
  if (raw === "settlements" || raw === "payouts") return "settlements";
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
        {/* Eyris Clean Underline Tab Bar */}
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar border-b border-[#e5e5e5]">
          {FINANCE_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleSelectTab(tab.id)}
                className={`inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? "border-[#286cf0] text-[#286cf0]"
                    : "border-transparent text-[#717680] hover:text-[#171717]"
                }`}
              >
                <Icon className="size-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Active View */}
        {activeTab === "overview" && <OneViewCommandCenter />}
        {activeTab === "order-audit" && <PaisaAuditLedgerView />}
        {activeTab === "settlements" && <PayoutsAndCashVaultView />}
        {activeTab === "rules" && <FreshFinanceRulesView />}
        {activeTab === "tax-center" && <ExpensesAndTaxView />}
      </div>
    </AdminShell>
  );
}

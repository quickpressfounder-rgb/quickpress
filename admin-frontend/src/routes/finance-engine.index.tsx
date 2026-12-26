import { useEffect, useState } from "react";
import { createFileRoute, useNavigate, useRouterState } from "@tanstack/react-router";
import { LayoutGrid, Receipt, Sliders, Wallet } from "lucide-react";

import { AdminShell } from "../components/AdminShell";
import { requireAdminSession } from "../lib/require-admin-session";
import { adminHead } from "../lib/head";
import { OneViewCommandCenter } from "../components/finance-v2/OneViewCommandCenter";
import { PayoutsAndCashVaultView } from "../components/finance-v2/PayoutsAndCashVaultView";
import { FreshFinanceRulesView } from "../components/finance-v2/FreshFinanceRulesView";
import { ExpensesAndTaxView } from "../components/finance-v2/ExpensesAndTaxView";

type FinanceTab = "overview" | "settlements" | "rules" | "tax-center";

const FINANCE_TABS: Array<{ id: FinanceTab; label: string; icon: any }> = [
  { id: "overview", label: "One-View Business Position", icon: LayoutGrid },
  { id: "settlements", label: "Payouts & Cash Vault", icon: Wallet },
  { id: "rules", label: "Fresh Finance Rules", icon: Sliders },
  { id: "tax-center", label: "Expenses & Tax", icon: Receipt },
];

export const Route = createFileRoute("/finance-engine/")({
  ssr: false,
  beforeLoad: () => requireAdminSession(),
  head: () =>
    adminHead(
      "QuickPress Finance Engine",
      "One-View Business Financial Position, KPI End-to-End Tracking, Payouts, Rules & Tax"
    ),
  component: FinanceEnginePage,
});

function resolveTab(raw?: string | null): FinanceTab {
  if (raw === "settlements" || raw === "payouts") return "settlements";
  if (raw === "rules") return "rules";
  if (raw === "tax-center" || raw === "expenses" || raw === "reports") return "tax-center";
  return "overview";
}

export function FinanceEnginePage() {
  const navigate = useNavigate();
  const search = useRouterState({ select: (s) => s.location.search as Record<string, any> });
  const tabParam = search?.["tab"] as string | undefined;
  const initialTab = resolveTab(
    tabParam ||
      (typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("tab") : null)
  );
  const [activeTab, setActiveTab] = useState<FinanceTab>(initialTab);

  useEffect(() => {
    const next = resolveTab(tabParam);
    setActiveTab(next);
  }, [tabParam]);

  const handleSelectTab = (tab: FinanceTab) => {
    setActiveTab(tab);
    void navigate({ to: "/finance-engine", search: { tab } as any });
  };

  return (
    <AdminShell
      title="QuickPress Finance Engine"
      description="Fresh One-View business position, full-page KPI end-to-end tracking, payouts, rules, and tax ledger."
    >
      <div className="space-y-5">
        {/* Clean 4-Tab Bar */}
        <div className="flex flex-wrap items-center gap-2 border-b border-border pb-3">
          {FINANCE_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleSelectTab(tab.id)}
                className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-colors cursor-pointer ${
                  active
                    ? "bg-primary text-primary-foreground shadow-2xs"
                    : "bg-card border border-border text-foreground hover:bg-accent hover:text-accent-foreground"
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
        {activeTab === "settlements" && <PayoutsAndCashVaultView />}
        {activeTab === "rules" && <FreshFinanceRulesView />}
        {activeTab === "tax-center" && <ExpensesAndTaxView />}
      </div>
    </AdminShell>
  );
}


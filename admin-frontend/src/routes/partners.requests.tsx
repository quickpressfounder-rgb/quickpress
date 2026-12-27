import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, Building2, FileCheck2, RefreshCw, Store } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { AdminShell } from "../components/AdminShell";
import { PageHeaderBar } from "../components/layout/PagePrimitives";
import { PartnerRequestsHistoryBox } from "../components/partners/PartnerRequestsHistoryBox";
import {
  DEFAULT_PARTNERS_FILTERS,
  fetchPartnersCommand,
} from "../api/partners";
import { adminHead } from "../lib/head";
import { requireAdminSession } from "../lib/require-admin-session";

export const Route = createFileRoute("/partners/requests")({
  ssr: false,
  beforeLoad: () => requireAdminSession(),
  head: () =>
    adminHead(
      "Partner Request Box & Approval History",
      "Pending store onboarding, profile/KYC change diffs & complete chronological approval history."
    ),
  component: PartnerRequestsPage,
});

function PartnerRequestsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const summaryQuery = useQuery({
    queryKey: ["admin", "partners", "command", "summary_only"],
    queryFn: () => fetchPartnersCommand(DEFAULT_PARTNERS_FILTERS),
    staleTime: 25000,
  });

  const partnersCount = summaryQuery.data?.partners?.length ?? 0;
  const kpis = summaryQuery.data?.kpis;
  const pendingCount =
    (kpis?.partner_requests_queue.pendingRequests ?? 0) +
    (kpis?.partner_requests_queue.pendingOnboarding ?? 0);

  return (
    <AdminShell
      title="Partner Request Box & Approval History"
      subtitle="Pending Onboarding, KYC / PAN / Bank Diffs & Chronological Governance Audit"
    >
      <div className="space-y-5">
        <PageHeaderBar
          eyebrow="Partner Governance"
          title="Partner Request Box & Complete Approval History"
          description="Inspect field-level previous vs requested changes, approve or reject live requests, and open any Store 360° profile"
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Link
                to="/partners"
                className="inline-flex items-center gap-1.5 h-8 rounded-xl border border-border bg-card px-3 text-xs font-bold text-foreground hover:bg-accent"
              >
                <ArrowLeft className="size-3.5" />
                <span>Partners Command</span>
              </Link>
              <button
                type="button"
                onClick={() => {
                  void queryClient.invalidateQueries({ queryKey: ["admin", "partner-approvals"] });
                  void queryClient.invalidateQueries({ queryKey: ["admin", "partners"] });
                }}
                className="inline-flex items-center justify-center h-8 rounded-xl border border-border bg-card px-2.5 text-foreground hover:bg-accent cursor-pointer"
              >
                <RefreshCw className="size-3.5" />
              </button>
            </div>
          }
        />

        {/* Route Switcher Strip */}
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/partners"
            className="inline-flex items-center gap-1.5 h-8.5 rounded-xl border border-border bg-card px-3.5 text-xs font-bold text-foreground hover:bg-accent"
          >
            <Store className="size-3.5" />
            <span>Directory &amp; Charts ({partnersCount})</span>
          </Link>

          <Link
            to="/partners/requests"
            className="inline-flex items-center gap-1.5 h-8.5 rounded-xl bg-primary px-3.5 text-xs font-bold text-primary-foreground shadow-2xs"
          >
            <FileCheck2 className="size-3.5" />
            <span>Partner Request Box &amp; Approval History</span>
            {pendingCount > 0 ? (
              <span className="rounded-md bg-amber-500 px-1.5 py-0.5 text-[10px] font-black text-white">
                {pendingCount}
              </span>
            ) : null}
          </Link>

          <Link
            to="/partners/b2b"
            className="inline-flex items-center gap-1.5 h-8.5 rounded-xl border border-border bg-card px-3.5 text-xs font-bold text-foreground hover:bg-accent"
          >
            <Building2 className="size-3.5" />
            <span>B2B Bulk Partners</span>
          </Link>
        </div>

        <PartnerRequestsHistoryBox
          onSelectPartner={(pid) =>
            void navigate({
              to: "/partners/$partnerId" as any,
              params: { partnerId: pid } as any,
            })
          }
        />
      </div>
    </AdminShell>
  );
}


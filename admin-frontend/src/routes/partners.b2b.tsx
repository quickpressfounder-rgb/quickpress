import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, Building2, ExternalLink, FileCheck2, Store } from "lucide-react";
import { useQuery } from "@tanstack/react-query";

import { AdminShell } from "../components/AdminShell";
import { PageHeaderBar } from "../components/layout/PagePrimitives";
import { B2BPartnersBox } from "./-b2b-partners-box";
import { DEFAULT_PARTNERS_FILTERS, fetchPartnersCommand } from "../api/partners";
import { adminHead } from "../lib/head";
import { requireAdminSession } from "../lib/require-admin-session";

export const Route = createFileRoute("/partners/b2b")({
  ssr: false,
  beforeLoad: () => requireAdminSession(),
  head: () =>
    adminHead(
      "B2B Bulk Partners & Commercial Leads",
      "Commercial hotel, hospital, salon & bulk institution laundry partnerships."
    ),
  component: PartnerB2BPage,
});

function PartnerB2BPage() {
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
      title="B2B Bulk Partners & Institutional Inquiries"
      subtitle="Hotel, Hospital, Hostel & Corporate Bulk Laundry Partnerships"
    >
      <div className="space-y-5">
        <PageHeaderBar
          eyebrow="Commercial Network"
          title="B2B Bulk Partners & Institutional Accounts"
          description="Track commercial leads, trials, contracts & daily bulk laundry volume"
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Link
                to="/partners"
                className="inline-flex items-center gap-1.5 h-8 rounded-xl border border-border bg-card px-3 text-xs font-bold text-foreground hover:bg-accent"
              >
                <ArrowLeft className="size-3.5" />
                <span>Partners Command</span>
              </Link>
              <Link
                to="/b2b"
                className="inline-flex items-center gap-1.5 h-8 rounded-xl bg-primary px-3 text-xs font-bold text-primary-foreground hover:opacity-95"
              >
                <span>Open Full B2B Console</span>
                <ExternalLink className="size-3.5" />
              </Link>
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
            className="inline-flex items-center gap-1.5 h-8.5 rounded-xl border border-border bg-card px-3.5 text-xs font-bold text-foreground hover:bg-accent"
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
            className="inline-flex items-center gap-1.5 h-8.5 rounded-xl bg-primary px-3.5 text-xs font-bold text-primary-foreground shadow-2xs"
          >
            <Building2 className="size-3.5" />
            <span>B2B Bulk Partners</span>
          </Link>
        </div>

        <B2BPartnersBox />
      </div>
    </AdminShell>
  );
}


import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { ArrowLeft, Download, ExternalLink, RefreshCw } from "lucide-react";

import { fetchFinanceV2ScopeDetail, type FinanceV2Filters } from "@/api/finance-v2";
import { PageHeaderBar, PanelCard, TappableKpiTile } from "@/components/layout/PagePrimitives";
import { AnimatedCounter } from "@/components/ui/AnimatedCounter";
import { downloadFinanceCsv, formatExactInr, KPI_LIST } from "./kpiMeta";

export function FinanceScopeDetailView({
  initialFilters,
}: {
  initialFilters: Partial<FinanceV2Filters>;
}) {
  const navigate = useNavigate();
  const [tab, setTab] = useState<"orders" | "partners" | "riders" | "txs">("orders");

  const query = useQuery({
    queryKey: ["finance-v2", "scope-detail", initialFilters],
    queryFn: () => fetchFinanceV2ScopeDetail(initialFilters),
    placeholderData: keepPreviousData,
  });

  const d = query.data;
  const scopeBits = [
    initialFilters.area && initialFilters.area !== "all" ? initialFilters.area : null,
    initialFilters.pincode && initialFilters.pincode !== "all"
      ? `PIN ${initialFilters.pincode}`
      : null,
    initialFilters.city && initialFilters.city !== "all" ? initialFilters.city : null,
    initialFilters.dateFrom
      ? initialFilters.dateFrom === initialFilters.dateTo
        ? initialFilters.dateFrom
        : `${initialFilters.dateFrom} → ${initialFilters.dateTo || "Now"}`
      : null,
  ].filter(Boolean);
  const scopeLabel = scopeBits.length ? scopeBits.join(" · ") : "Filtered Scope";

  const orders = d?.orders || [];
  const partners = d?.partners || [];
  const riders = d?.riders || [];
  const txs = d?.transactions || [];

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-1.5 text-xs font-medium text-[#717680]">
        <button
          type="button"
          onClick={() =>
            void navigate({ to: "/finance-engine", search: { tab: "overview" } as any })
          }
          className="hover:text-[#171717] cursor-pointer"
        >
          Finance Engine / One-View
        </button>
        <span>/</span>
        <span className="text-[#171717] font-semibold">{scopeLabel}</span>
      </div>

      <PageHeaderBar
        eyebrow="Scoped Financial Breakdown"
        title={scopeLabel}
        actions={
          <>
            <button
              type="button"
              onClick={() =>
                void navigate({ to: "/finance-engine", search: { tab: "overview" } as any })
              }
              className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] cursor-pointer"
            >
              <ArrowLeft className="size-3.5" />
              <span>Back to One-View</span>
            </button>
            <button
              type="button"
              onClick={() => void query.refetch()}
              className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] cursor-pointer"
            >
              <RefreshCw
                className={`size-3.5 ${query.isFetching ? "animate-spin text-[#286cf0]" : ""}`}
              />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              disabled={!orders.length}
              onClick={() =>
                downloadFinanceCsv(
                  `QuickPress_Scope_${new Date().toISOString().slice(0, 10)}.csv`,
                  ["Order", "Date", "Status", "Partner", "Rider", "Customer Paid", "Partner Net", "Rider Net", "QP Tax", "Margin"],
                  orders.map((o) => [
                    o.orderCode,
                    o.date,
                    o.status,
                    o.partnerName,
                    o.riderName,
                    o.customerPaid,
                    o.partnerNetPayout,
                    o.riderNetPayout,
                    o.quickpressTaxHeld,
                    o.platformNetMargin,
                  ])
                )
              }
              className="inline-flex items-center gap-1.5 h-8 rounded-lg bg-[#286cf0] px-3 text-xs font-semibold text-white disabled:opacity-40 cursor-pointer"
            >
              <Download className="size-3.5" />
              <span>Export Scope CSV</span>
            </button>
          </>
        }
      />

      {/* Uniform 5-5-5 Scoped KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3.5">
        {KPI_LIST.map((item) => {
          const Icon = item.icon;
          const card = d?.kpis?.[item.key];
          const val = item.isCount ? Number(card?.count ?? 0) : Number(card?.amount ?? 0);
          return (
            <TappableKpiTile
              key={item.key}
              label={card?.label || item.label}
              icon={<Icon className="size-4" />}
              value={
                query.isLoading && !d ? (
                  "—"
                ) : (
                  <AnimatedCounter
                    value={val}
                    format={item.isCount ? "number" : "inr"}
                    decimals={item.isCount ? 0 : 2}
                  />
                )
              }
              subtext={card?.subtext || ""}
              onClick={() =>
                void navigate({
                  to:
                    item.key === "today_payouts"
                      ? ("/finance-engine/today-payouts" as any)
                      : ("/finance-engine/$kpiKey" as any),
                  params: item.key === "today_payouts" ? undefined : ({ kpiKey: item.key } as any),
                  search: initialFilters as any,
                })
              }
            />
          );
        })}
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-[#e5e5e5] pb-2.5">
        {[
          { id: "orders", label: `Orders (${orders.length})` },
          { id: "partners", label: `Partners (${partners.length})` },
          { id: "riders", label: `Captains (${riders.length})` },
          { id: "txs", label: `All Transactions (${txs.length})` },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id as any)}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
              tab === t.id
                ? "bg-[#286cf0] text-white"
                : "bg-white border border-[#e5e5e5] text-[#171717]"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "orders" && (
        <PanelCard title="Scoped Orders & Paisa Reconciliation">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#e5e5e5] bg-[#fafafa] text-[#717680] font-semibold">
                <tr>
                  <th className="py-2.5 px-3">Order / Date</th>
                  <th className="py-2.5 px-3">Customer • Partner</th>
                  <th className="py-2.5 px-3">Captain</th>
                  <th className="py-2.5 px-3 text-right">Customer Paid</th>
                  <th className="py-2.5 px-3 text-right">Partner Net</th>
                  <th className="py-2.5 px-3 text-right">Rider Net</th>
                  <th className="py-2.5 px-3 text-right">QP Tax</th>
                  <th className="py-2.5 px-3 text-right">Margin</th>
                  <th className="py-2.5 px-3 text-right">Inspect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e5e5e5]/70">
                {orders.map((o) => (
                  <tr
                    key={o.orderId}
                    onClick={() =>
                      void navigate({ to: `/orders?inspect=${encodeURIComponent(o.orderCode)}` as any })
                    }
                    className="hover:bg-[#fafafa] cursor-pointer"
                  >
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span className="font-mono font-semibold text-[#286cf0]">{o.orderCode}</span>
                      <div className="text-[11px] text-[#717680]">
                        {o.date} · {o.status}
                      </div>
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-medium text-[#171717]">{o.customerName}</div>
                      <div className="text-[11px] text-[#717680]">{o.partnerName}</div>
                    </td>
                    <td className="py-2.5 px-3 text-[#717680]">{o.riderName}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums font-semibold">
                      {formatExactInr(o.customerPaid)}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums">{formatExactInr(o.partnerNetPayout)}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums">{formatExactInr(o.riderNetPayout)}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums">{formatExactInr(o.quickpressTaxHeld)}</td>
                    <td
                      className={`py-2.5 px-3 text-right tabular-nums font-semibold ${
                        o.platformNetMargin >= 0 ? "text-[#05ac5f]" : "text-[#eb4137]"
                      }`}
                    >
                      {formatExactInr(o.platformNetMargin)}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <ExternalLink className="size-3.5 inline text-[#286cf0]" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </PanelCard>
      )}

      {tab === "partners" && (
        <PanelCard title="Scoped Partners & Settlement Status">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#e5e5e5] bg-[#fafafa] text-[#717680] font-semibold">
                <tr>
                  <th className="py-2.5 px-3">Partner Store</th>
                  <th className="py-2.5 px-3 text-right">Orders</th>
                  <th className="py-2.5 px-3 text-right">GMV</th>
                  <th className="py-2.5 px-3 text-right">7d Matured</th>
                  <th className="py-2.5 px-3 text-right">Net Payable</th>
                  <th className="py-2.5 px-3 text-right">Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e5e5e5]/70">
                {partners.map((p) => (
                  <tr
                    key={p.partnerId}
                    onClick={() =>
                      void navigate({
                        to: "/finance-engine/partner/$partnerId" as any,
                        params: { partnerId: p.partnerId } as any,
                      })
                    }
                    className="hover:bg-[#fafafa] cursor-pointer"
                  >
                    <td className="py-2.5 px-3 font-semibold text-[#286cf0]">{p.businessName}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums">{p.orderCount}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums">{formatExactInr(p.grossRevenue)}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums font-semibold">{formatExactInr(p.maturedPayable)}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums font-semibold">{formatExactInr(p.netPayable)}</td>
                    <td className="py-2.5 px-3 text-right">
                      <ExternalLink className="size-3.5 inline text-[#286cf0]" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </PanelCard>
      )}

      {tab === "riders" && (
        <PanelCard title="Scoped Captains & COD Custody">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#e5e5e5] bg-[#fafafa] text-[#717680] font-semibold">
                <tr>
                  <th className="py-2.5 px-3">Captain</th>
                  <th className="py-2.5 px-3 text-right">Trips</th>
                  <th className="py-2.5 px-3 text-right">Net Payable</th>
                  <th className="py-2.5 px-3 text-right">COD Pending</th>
                  <th className="py-2.5 px-3 text-right">Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e5e5e5]/70">
                {riders.map((r) => (
                  <tr
                    key={r.riderId}
                    onClick={() =>
                      void navigate({
                        to: "/finance-engine/rider/$riderId" as any,
                        params: { riderId: r.riderId } as any,
                      })
                    }
                    className="hover:bg-[#fafafa] cursor-pointer"
                  >
                    <td className="py-2.5 px-3 font-semibold text-[#286cf0]">{r.riderName}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums">{r.tripCount}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums font-semibold">{formatExactInr(r.netPayable)}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums text-[#eb4137]">{formatExactInr(r.codPendingCash)}</td>
                    <td className="py-2.5 px-3 text-right">
                      <ExternalLink className="size-3.5 inline text-[#286cf0]" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </PanelCard>
      )}

      {tab === "txs" && (
        <PanelCard title="All Scoped Finance Events">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#e5e5e5] bg-[#fafafa] text-[#717680] font-semibold">
                <tr>
                  <th className="py-2.5 px-3">Date</th>
                  <th className="py-2.5 px-3">App</th>
                  <th className="py-2.5 px-3">Title</th>
                  <th className="py-2.5 px-3">Actor</th>
                  <th className="py-2.5 px-3 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e5e5e5]/70">
                {txs.map((t) => (
                  <tr key={t.txId} className="hover:bg-[#fafafa]">
                    <td className="py-2.5 px-3 font-mono text-[#717680]">{t.ymd}</td>
                    <td className="py-2.5 px-3">{t.sourceApp}</td>
                    <td className="py-2.5 px-3 font-medium text-[#171717]">{t.title}</td>
                    <td className="py-2.5 px-3 text-[#717680]">{t.actorName}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums font-semibold">{formatExactInr(t.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </PanelCard>
      )}
    </div>
  );
}


import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import {
  ArrowLeft,
  Building2,
  CalendarCheck2,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Landmark,
  RefreshCw,
  Search,
  Wallet,
} from "lucide-react";

import { fetchFinanceV2PartnerDetail } from "@/api/finance-v2";
import { PageHeaderBar, PanelCard, TappableKpiTile } from "@/components/layout/PagePrimitives";
import { AnimatedCounter } from "@/components/ui/AnimatedCounter";
import { useStaffPermissions } from "@/lib/rbac";
import { downloadFinanceCsv, formatExactInr } from "./kpiMeta";
import { CycleStatusBadge, DisburseUtrModal, type DisburseTarget } from "./PayoutModals";

export function PartnerPayoutDetailView({ partnerId }: { partnerId: string }) {
  const navigate = useNavigate();
  const { canPay } = useStaffPermissions();
  const allowPay = canPay("finance-engine");
  const [search, setSearch] = useState("");
  const [disburseTarget, setDisburseTarget] = useState<DisburseTarget | null>(null);

  const query = useQuery({
    queryKey: ["finance-v2", "partner-detail", partnerId],
    queryFn: () => fetchFinanceV2PartnerDetail(partnerId, { timeframe: "all" }),
    placeholderData: keepPreviousData,
  });

  const data = query.data;
  const p = data?.partner;
  const orders = (data?.orders || []).filter((o) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      o.orderCode.toLowerCase().includes(q) ||
      o.customerName.toLowerCase().includes(q) ||
      o.area.toLowerCase().includes(q) ||
      o.utr.toLowerCase().includes(q)
    );
  });
  const disbursals = data?.disbursals || [];

  const handleExportPartnerCsv = () => {
    if (!p) return;
    downloadFinanceCsv(
      `QuickPress_Partner_${p.partnerId}_Statement.csv`,
      [
        "Order Code",
        "Date",
        "Unlock Date (7d)",
        "Status",
        "Customer",
        "Area",
        "Items Subtotal",
        "Commission",
        "Comm GST+TCS+TDS",
        "Partner Net",
        "Paid",
        "Pending",
        "UTR",
      ],
      orders.map((o) => [
        o.orderCode,
        o.date,
        o.unlockDate,
        o.status,
        o.customerName,
        o.area,
        o.itemsSubtotal,
        o.commission,
        Number(o.commissionGst + o.tcs + o.tds).toFixed(2),
        o.partnerNetPayout,
        o.settledAmount,
        o.pendingAmount,
        o.utr,
      ])
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-1.5 text-xs font-medium text-[#717680]">
        <button
          type="button"
          onClick={() =>
            void navigate({ to: "/finance-engine", search: { tab: "settlements" } as any })
          }
          className="hover:text-[#171717] cursor-pointer"
        >
          Finance Engine / Payouts
        </button>
        <span>/</span>
        <span className="text-[#171717] font-semibold">{p?.businessName || partnerId}</span>
      </div>

      <PageHeaderBar
        eyebrow={`${data?.partnerCycleDays ?? 7}-Day Rolling Cycle · ${p?.gstRegistrationType || "Store"}`}
        title={p ? `${p.businessName} — Settlement Dossier` : `Partner ${partnerId}`}
        actions={
          <>
            <button
              type="button"
              onClick={() =>
                void navigate({ to: "/finance-engine", search: { tab: "settlements" } as any })
              }
              className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
            >
              <ArrowLeft className="size-3.5" />
              <span>Back to Payouts</span>
            </button>
            <button
              type="button"
              onClick={() => void query.refetch()}
              className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
            >
              <RefreshCw
                className={`size-3.5 ${query.isFetching ? "animate-spin text-[#286cf0]" : ""}`}
              />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={handleExportPartnerCsv}
              disabled={!orders.length}
              className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] disabled:opacity-40 cursor-pointer"
            >
              <Download className="size-3.5" />
              <span>Export CSV</span>
            </button>
            {p && p.netPayable > 0.01 ? (
              <button
                type="button"
                disabled={!allowPay}
                onClick={() =>
                  setDisburseTarget({
                    entityId: p.partnerId,
                    entityType: "partner",
                    name: p.businessName,
                    amount: p.maturedPayable > 0.01 ? p.maturedPayable : p.netPayable,
                    ...(p.maturedOrderIds.length ? { orderIds: p.maturedOrderIds } : {}),
                  })
                }
                className="inline-flex items-center gap-1.5 h-8 rounded-lg bg-[#286cf0] hover:bg-[#1f5ad1] disabled:opacity-50 px-3.5 text-xs font-semibold text-white cursor-pointer"
              >
                <span>
                  {p.maturedPayable > 0.01 ? "Settle Matured UTR" : "Advance Settle UTR"}
                </span>
              </button>
            ) : null}
          </>
        }
      />

      {p ? (
        <>
          {/* Partner Bank & Identity Bar */}
          <div className="rounded-lg border border-[#e5e5e5] bg-white px-4 py-3 grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
            <div>
              <p className="text-[11px] font-medium text-[#717680]">Owner &amp; Phone</p>
              <p className="font-semibold text-[#171717]">
                {p.ownerName || "—"} · {p.phone || "No phone"}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium text-[#717680]">Location &amp; Track</p>
              <p className="font-semibold text-[#171717]">
                {p.area} ({p.city} · {p.pincode || "—"}) ·{" "}
                {p.usesOwnRiders ? "Own Fleet" : p.track}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium text-[#717680]">Bank / UPI Details</p>
              <p className="font-mono font-semibold text-[#171717]">
                {p.bankDetails.upiId ||
                  `${p.bankDetails.bankName} ${p.bankDetails.accountNumberMasked}`}
                {p.bankDetails.ifsc ? ` · ${p.bankDetails.ifsc}` : ""}
              </p>
            </div>
            <div className="flex items-center justify-between md:justify-end">
              <CycleStatusBadge
                status={p.status}
                cycleDays={p.cycleDays}
                unlockDate={p.nextUnlockDate}
                utr={p.utr}
              />
            </div>
          </div>

          {/* 5 Equal Partner KPIs */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
            <TappableKpiTile
              label="Total Earned (Net)"
              icon={<Building2 className="size-4" />}
              value={<AnimatedCounter value={p.totalEarned} format="inr" decimals={2} />}
              subtext={`${p.orderCount} realized orders · GMV ₹${p.grossRevenue.toLocaleString("en-IN")}`}
            />
            <TappableKpiTile
              label="7d Matured (Due Today)"
              icon={<CalendarCheck2 className="size-4" />}
              tone={p.maturedPayable > 0 ? "primary" : "default"}
              value={<AnimatedCounter value={p.maturedPayable} format="inr" decimals={2} />}
              subtext={`${p.maturedOrderIds.length} matured orders`}
            />
            <TappableKpiTile
              label="In 7-Day Cycle Hold"
              icon={<Clock className="size-4" />}
              tone={p.accruingPayable > 0 ? "warning" : "default"}
              value={<AnimatedCounter value={p.accruingPayable} format="inr" decimals={2} />}
              subtext={p.nextUnlockDate ? `Next unlock ${p.nextUnlockDate}` : "All matured"}
            />
            <TappableKpiTile
              label="Already Settled (UTR)"
              icon={<CheckCircle2 className="size-4" />}
              value={<AnimatedCounter value={p.settledAmount} format="inr" decimals={2} />}
              subtext={p.utr ? `Last UTR: ${p.utr}` : "No disbursals yet"}
            />
            <TappableKpiTile
              label="Partner Wallet Balance"
              icon={<Wallet className="size-4" />}
              value={<AnimatedCounter value={p.walletBalance} format="inr" decimals={2} />}
              subtext={`TDS ${formatExactInr(p.tdsDeducted)} · Comm ${formatExactInr(p.commissionDeducted)}`}
            />
          </div>
        </>
      ) : null}

      {/* Order-by-Order Settlement History */}
      <PanelCard
        title={`Order Settlement History (${orders.length})`}
        actions={
          <div className="relative w-60">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-[#717680]" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search order #, area, customer, UTR..."
              className="h-8 w-full rounded-lg border border-[#d5d7da] bg-white pl-8 pr-3 text-xs text-[#171717]"
            />
          </div>
        }
      >
        {orders.length === 0 ? (
          <div className="p-8 text-center text-xs font-medium text-[#717680]">
            No orders recorded for this partner in selected period.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#e5e5e5] bg-[#fafafa] text-[#717680] font-semibold">
                <tr>
                  <th className="py-2.5 px-3">Order / Date</th>
                  <th className="py-2.5 px-3">7d Unlock Date</th>
                  <th className="py-2.5 px-3">Customer / Area</th>
                  <th className="py-2.5 px-3 text-right">Items Base</th>
                  <th className="py-2.5 px-3 text-right">Comm + Tax</th>
                  <th className="py-2.5 px-3 text-right">Net Partner</th>
                  <th className="py-2.5 px-3 text-right">Paid</th>
                  <th className="py-2.5 px-3 text-right">Pending</th>
                  <th className="py-2.5 px-3">Status / UTR</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e5e5e5]/70">
                {orders.map((o) => (
                  <tr
                    key={o.orderId}
                    onClick={() =>
                      void navigate({
                        to: `/orders?inspect=${encodeURIComponent(o.orderCode)}` as any,
                      })
                    }
                    className="hover:bg-[#fafafa] cursor-pointer"
                  >
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span className="font-mono font-semibold text-[#286cf0] hover:underline">
                        {o.orderCode}
                      </span>
                      <div className="text-[11px] text-[#717680]">
                        {o.date} · {o.status}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[11px]">
                      {o.isRealized ? (
                        <span className={o.matured ? "text-[#05ac5f] font-semibold" : "text-amber-700"}>
                          {o.unlockDate} {o.matured ? "(Ready)" : "(Cycle)"}
                        </span>
                      ) : (
                        <span className="text-[#717680]">—</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-medium text-[#171717]">{o.customerName}</div>
                      <div className="text-[11px] text-[#717680]">
                        {o.area} ({o.pincode})
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums text-[#171717]">
                      {formatExactInr(o.itemsSubtotal)}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums text-[#717680]">
                      {formatExactInr(o.commission + o.commissionGst + o.tcs + o.tds)}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-[#171717]">
                      {formatExactInr(o.partnerNetPayout)}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums text-[#05ac5f]">
                      {formatExactInr(o.settledAmount)}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-amber-700">
                      {formatExactInr(o.pendingAmount)}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      {o.isRefunded ? (
                        <span className="rounded-md bg-[#eb4137]/10 px-2 py-0.5 text-[10px] font-semibold text-[#eb4137]">
                          REFUNDED {formatExactInr(o.refundAmount)}
                        </span>
                      ) : o.settled ? (
                        <span className="rounded-md bg-[#05ac5f]/10 px-2 py-0.5 text-[10px] font-semibold text-[#048a4c]">
                          PAID {o.utr || ""}
                        </span>
                      ) : o.isRealized ? (
                        <span className="rounded-md bg-[#286cf0]/10 px-2 py-0.5 text-[10px] font-semibold text-[#286cf0]">
                          {o.matured ? "DUE TODAY" : "IN CYCLE"}
                        </span>
                      ) : (
                        <span className="text-[11px] text-[#717680]">{o.status}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </PanelCard>

      {/* Bank UTR Disbursal History */}
      <PanelCard title={`Bank UTR Disbursal History (${disbursals.length})`} icon={<Landmark className="size-4" />}>
        {disbursals.length === 0 ? (
          <div className="p-6 text-center text-xs text-[#717680]">
            No bank UTR payouts disbursed yet for this partner.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#e5e5e5] bg-[#fafafa] text-[#717680] font-semibold">
                <tr>
                  <th className="py-2 px-3">Date</th>
                  <th className="py-2 px-3">UTR Reference</th>
                  <th className="py-2 px-3">Rail</th>
                  <th className="py-2 px-3">Notes / Paid By</th>
                  <th className="py-2 px-3 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e5e5e5]/70">
                {disbursals.map((d) => (
                  <tr key={d.id} className="hover:bg-[#fafafa]">
                    <td className="py-2 px-3 font-mono text-[#717680]">
                      {d.paidAt.slice(0, 19).replace("T", " ")}
                    </td>
                    <td className="py-2 px-3 font-mono font-semibold text-[#171717]">{d.utr}</td>
                    <td className="py-2 px-3 text-[#717680]">{d.mode}</td>
                    <td className="py-2 px-3 text-[#717680]">
                      {d.notes} ({d.paidBy})
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums font-semibold text-[#05ac5f]">
                      {formatExactInr(d.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </PanelCard>

      <DisburseUtrModal
        key={disburseTarget ? `${disburseTarget.entityId}-${disburseTarget.amount}` : "none"}
        target={disburseTarget}
        onClose={() => setDisburseTarget(null)}
      />
    </div>
  );
}


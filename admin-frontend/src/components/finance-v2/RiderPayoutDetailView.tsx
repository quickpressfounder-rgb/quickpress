import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import {
  ArrowLeft,
  CalendarCheck2,
  CheckCircle2,
  Clock,
  Download,
  Landmark,
  RefreshCw,
  Search,
  Truck,
  Vault,
} from "lucide-react";

import { fetchFinanceV2RiderDetail } from "@/api/finance-v2";
import { PageHeaderBar, PanelCard, TappableKpiTile } from "@/components/layout/PagePrimitives";
import { AnimatedCounter } from "@/components/ui/AnimatedCounter";
import { useStaffPermissions } from "@/lib/rbac";
import { downloadFinanceCsv, formatExactInr } from "./kpiMeta";
import {
  CycleStatusBadge,
  DisburseUtrModal,
  RecordCodDepositModal,
  type CodDepositTarget,
  type DisburseTarget,
} from "./PayoutModals";

export function RiderPayoutDetailView({ riderId }: { riderId: string }) {
  const navigate = useNavigate();
  const { canPay } = useStaffPermissions();
  const allowPay = canPay("finance-engine");
  const [subTab, setSubTab] = useState<"trips" | "cod" | "disbursals">("trips");
  const [search, setSearch] = useState("");
  const [disburseTarget, setDisburseTarget] = useState<DisburseTarget | null>(null);
  const [codTarget, setCodTarget] = useState<CodDepositTarget | null>(null);

  const query = useQuery({
    queryKey: ["finance-v2", "rider-detail", riderId],
    queryFn: () => fetchFinanceV2RiderDetail(riderId, { timeframe: "all" }),
    placeholderData: keepPreviousData,
  });

  const data = query.data;
  const r = data?.rider;
  const trips = (data?.trips || []).filter((t) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      t.orderCode.toLowerCase().includes(q) ||
      t.partnerName.toLowerCase().includes(q) ||
      t.customerName.toLowerCase().includes(q) ||
      t.area.toLowerCase().includes(q)
    );
  });
  const codCollections = data?.codCollections || [];
  const codDeposits = data?.codDeposits || [];
  const disbursals = data?.disbursals || [];

  const handleExportCsv = () => {
    if (!r) return;
    downloadFinanceCsv(
      `QuickPress_Captain_${r.riderId}_Ledger.csv`,
      [
        "Order Code",
        "Date",
        "Unlock Date (1d)",
        "Partner",
        "Area",
        "Mode",
        "Trip Payout",
        "Paid",
        "Pending",
        "UTR",
      ],
      trips.map((t) => [
        t.orderCode,
        t.date,
        t.unlockDate,
        t.partnerName,
        t.area,
        t.paymentMode,
        t.riderNetPayout,
        t.settledAmount,
        t.pendingAmount,
        t.utr,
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
        <span className="text-[#171717] font-semibold">{r?.riderName || riderId}</span>
      </div>

      <PageHeaderBar
        eyebrow={`${data?.riderCycleDays ?? 1}-Day T+1 Daily Cycle · Captain Earnings & COD Custody`}
        title={r ? `${r.riderName} — Captain Finance 360°` : `Captain ${riderId}`}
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
              onClick={handleExportCsv}
              disabled={!trips.length}
              className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] disabled:opacity-40 cursor-pointer"
            >
              <Download className="size-3.5" />
              <span>Export CSV</span>
            </button>
            {r ? (
              <button
                type="button"
                disabled={!allowPay}
                onClick={() =>
                  setCodTarget({
                    riderId: r.riderId,
                    riderName: r.riderName,
                    pendingCash: r.codPendingCash,
                  })
                }
                className="inline-flex items-center gap-1.5 h-8 rounded-lg bg-[#05ac5f] hover:bg-[#048a4c] disabled:opacity-50 px-3 text-xs font-semibold text-white cursor-pointer"
              >
                <span>Record COD Deposit</span>
              </button>
            ) : null}
            {r && r.netPayable > 0.01 ? (
              <button
                type="button"
                disabled={!allowPay}
                onClick={() =>
                  setDisburseTarget({
                    entityId: r.riderId,
                    entityType: "rider",
                    name: r.riderName,
                    amount: r.maturedPayable > 0.01 ? r.maturedPayable : r.netPayable,
                    ...(r.maturedOrderIds.length ? { orderIds: r.maturedOrderIds } : {}),
                  })
                }
                className="inline-flex items-center gap-1.5 h-8 rounded-lg bg-[#286cf0] hover:bg-[#1f5ad1] disabled:opacity-50 px-3.5 text-xs font-semibold text-white cursor-pointer"
              >
                <span>Disburse Payout UTR</span>
              </button>
            ) : null}
          </>
        }
      />

      {r ? (
        <>
          {/* Identity & Bank Bar */}
          <div className="rounded-lg border border-[#e5e5e5] bg-white px-4 py-3 grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
            <div>
              <p className="text-[11px] font-medium text-[#717680]">Captain Contact &amp; City</p>
              <p className="font-semibold text-[#171717]">
                {r.phone || "No phone"} · {r.city}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium text-[#717680]">Fleet &amp; Vehicle</p>
              <p className="font-semibold text-[#171717]">
                {r.usesOwnFleet ? "Own-Store Fleet" : "QuickPress Captain"} · {r.vehicle}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium text-[#717680]">Payout Bank / UPI</p>
              <p className="font-mono font-semibold text-[#171717]">
                {r.bankDetails.upiId ||
                  `${r.bankDetails.bankName} ${r.bankDetails.accountNumberMasked}`}
                {r.bankDetails.ifsc ? ` · ${r.bankDetails.ifsc}` : ""}
              </p>
            </div>
            <div className="flex items-center justify-between md:justify-end">
              <CycleStatusBadge
                status={r.status}
                cycleDays={r.cycleDays}
                unlockDate={r.nextUnlockDate}
                utr={r.utr}
              />
            </div>
          </div>

          {/* 5 Equal Captain KPIs */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
            <TappableKpiTile
              label="1d Matured (Due Today)"
              icon={<CalendarCheck2 className="size-4" />}
              tone={r.maturedPayable > 0 ? "primary" : "default"}
              value={<AnimatedCounter value={r.maturedPayable} format="inr" decimals={2} />}
              subtext={`${r.maturedOrderIds.length} completed trips ready`}
            />
            <TappableKpiTile
              label="Today Trips Accruing"
              icon={<Clock className="size-4" />}
              value={<AnimatedCounter value={r.accruingPayable} format="inr" decimals={2} />}
              subtext={r.nextUnlockDate ? `Unlocks ${r.nextUnlockDate}` : "All matured"}
            />
            <TappableKpiTile
              label="Lifetime Settled (UTR)"
              icon={<CheckCircle2 className="size-4" />}
              value={<AnimatedCounter value={r.settledAmount} format="inr" decimals={2} />}
              subtext={`Earned total ${formatExactInr(r.totalEarned)}`}
            />
            <TappableKpiTile
              label="COD Cash Collected"
              icon={<Truck className="size-4" />}
              value={<AnimatedCounter value={r.codCollected} format="inr" decimals={2} />}
              subtext={`Deposited ${formatExactInr(r.codDeposited)}`}
              onClick={() => setSubTab("cod")}
            />
            <TappableKpiTile
              label="Pending COD Cash in Hand"
              icon={<Vault className="size-4" />}
              tone={r.codPendingCash > 0 ? "danger" : "default"}
              value={<AnimatedCounter value={r.codPendingCash} format="inr" decimals={2} />}
              subtext={
                r.codLastDepositAt
                  ? `Last dep ${r.codLastDepositAt}`
                  : "Tap to view COD & deposits"
              }
              onClick={() => setSubTab("cod")}
            />
          </div>
        </>
      ) : null}

      {/* Section Switcher */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-[#e5e5e5] pb-2.5">
        {[
          { id: "trips", label: `Trip Earnings (${trips.length})` },
          {
            id: "cod",
            label: `COD Collections & Deposits (${codCollections.length} / ${codDeposits.length})`,
          },
          { id: "disbursals", label: `UTR Disbursals (${disbursals.length})` },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id as any)}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
              subTab === t.id
                ? "bg-[#286cf0] text-white"
                : "bg-white border border-[#e5e5e5] text-[#171717] hover:border-[#d5d7da]"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {subTab === "trips" && (
        <PanelCard
          title="Trip-by-Trip Earnings & 1-Day Maturity"
          actions={
            <div className="relative w-60">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-[#717680]" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search order #, store, area..."
                className="h-8 w-full rounded-lg border border-[#d5d7da] bg-white pl-8 pr-3 text-xs text-[#171717]"
              />
            </div>
          }
        >
          {trips.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#717680]">
              No trip earnings recorded for this captain.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#e5e5e5] bg-[#fafafa] text-[#717680] font-semibold">
                  <tr>
                    <th className="py-2.5 px-3">Order / Date</th>
                    <th className="py-2.5 px-3">1d Unlock Date</th>
                    <th className="py-2.5 px-3">Partner Store · Area</th>
                    <th className="py-2.5 px-3">Mode</th>
                    <th className="py-2.5 px-3 text-right">Order Value</th>
                    <th className="py-2.5 px-3 text-right">Captain Payout</th>
                    <th className="py-2.5 px-3 text-right">Paid</th>
                    <th className="py-2.5 px-3 text-right">Pending</th>
                    <th className="py-2.5 px-3">Cycle / UTR</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e5e5e5]/70">
                  {trips.map((t) => (
                    <tr
                      key={t.orderId}
                      onClick={() =>
                        void navigate({
                          to: `/orders?inspect=${encodeURIComponent(t.orderCode)}` as any,
                        })
                      }
                      className="hover:bg-[#fafafa] cursor-pointer"
                    >
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span className="font-mono font-semibold text-[#286cf0] hover:underline">
                          {t.orderCode}
                        </span>
                        <div className="text-[11px] text-[#717680]">
                          {t.date} · {t.status}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px]">
                        {t.isRealized ? (
                          <span className={t.matured ? "text-[#05ac5f] font-semibold" : "text-amber-700"}>
                            {t.unlockDate} {t.matured ? "(Ready)" : "(T+1)"}
                          </span>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-medium text-[#171717]">{t.partnerName}</div>
                        <div className="text-[11px] text-[#717680]">
                          {t.area} ({t.pincode})
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-medium text-[#171717]">{t.paymentMode}</td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-[#717680]">
                        {formatExactInr(t.customerPaid)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-[#171717]">
                        {formatExactInr(t.riderNetPayout)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-[#05ac5f]">
                        {formatExactInr(t.settledAmount)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-amber-700">
                        {formatExactInr(t.pendingAmount)}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        {t.settled ? (
                          <span className="rounded-md bg-[#05ac5f]/10 px-2 py-0.5 text-[10px] font-semibold text-[#048a4c]">
                            PAID {t.utr || ""}
                          </span>
                        ) : t.isRealized ? (
                          <span className="rounded-md bg-[#286cf0]/10 px-2 py-0.5 text-[10px] font-semibold text-[#286cf0]">
                            {t.matured ? "DUE TODAY" : "TODAY TRIP"}
                          </span>
                        ) : (
                          <span className="text-[11px] text-[#717680]">{t.status}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </PanelCard>
      )}

      {subTab === "cod" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <PanelCard
            title={`Verified COD Deposit History (${codDeposits.length})`}
            actions={
              r ? (
                <button
                  type="button"
                  disabled={!allowPay}
                  onClick={() =>
                    setCodTarget({
                      riderId: r.riderId,
                      riderName: r.riderName,
                      pendingCash: r.codPendingCash,
                    })
                  }
                  className="h-8 rounded-lg bg-[#05ac5f] px-3 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
                >
                  + Record Deposit
                </button>
              ) : undefined
            }
          >
            {codDeposits.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#717680]">
                No COD cash or UPI deposits recorded for this captain yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#e5e5e5] bg-[#fafafa] text-[#717680] font-semibold">
                    <tr>
                      <th className="py-2 px-3">Date</th>
                      <th className="py-2 px-3">Mode / Reference</th>
                      <th className="py-2 px-3">Verified By</th>
                      <th className="py-2 px-3 text-right">Deposited</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#e5e5e5]/70">
                    {codDeposits.map((dp) => (
                      <tr key={dp.id} className="hover:bg-[#fafafa]">
                        <td className="py-2 px-3 font-mono text-[#717680]">{dp.ymd}</td>
                        <td className="py-2 px-3">
                          <div className="font-semibold text-[#171717]">{dp.mode}</div>
                          <div className="font-mono text-[11px] text-[#717680]">{dp.reference}</div>
                        </td>
                        <td className="py-2 px-3 text-[#717680]">
                          {dp.verifiedBy || dp.status}
                        </td>
                        <td className="py-2 px-3 text-right tabular-nums font-semibold text-[#05ac5f]">
                          {formatExactInr(dp.amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </PanelCard>

          <PanelCard title={`Order COD Cash Collections (${codCollections.length})`}>
            {codCollections.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#717680]">
                No COD order collections found for this captain.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#e5e5e5] bg-[#fafafa] text-[#717680] font-semibold">
                    <tr>
                      <th className="py-2 px-3">Date</th>
                      <th className="py-2 px-3">Order</th>
                      <th className="py-2 px-3 text-right">Collected</th>
                      <th className="py-2 px-3 text-right">Deposited</th>
                      <th className="py-2 px-3 text-right">Pending</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#e5e5e5]/70">
                    {codCollections.map((c) => (
                      <tr key={c.id} className="hover:bg-[#fafafa]">
                        <td className="py-2 px-3 font-mono text-[#717680]">{c.ymd}</td>
                        <td className="py-2 px-3 font-mono font-semibold text-[#286cf0]">
                          {c.orderCode}
                        </td>
                        <td className="py-2 px-3 text-right tabular-nums text-[#171717]">
                          {formatExactInr(c.collected)}
                        </td>
                        <td className="py-2 px-3 text-right tabular-nums text-[#05ac5f]">
                          {formatExactInr(c.deposited)}
                        </td>
                        <td className="py-2 px-3 text-right tabular-nums font-semibold text-[#eb4137]">
                          {formatExactInr(c.pending)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </PanelCard>
        </div>
      )}

      {subTab === "disbursals" && (
        <PanelCard title={`UTR Disbursal History (${disbursals.length})`} icon={<Landmark className="size-4" />}>
          {disbursals.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#717680]">
              No UTR payouts disbursed yet for this captain.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#e5e5e5] bg-[#fafafa] text-[#717680] font-semibold">
                  <tr>
                    <th className="py-2 px-3">Date</th>
                    <th className="py-2 px-3">UTR</th>
                    <th className="py-2 px-3">Mode</th>
                    <th className="py-2 px-3">Notes</th>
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
                      <td className="py-2 px-3 text-[#717680]">{d.notes}</td>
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
      )}

      <DisburseUtrModal
        key={disburseTarget ? `${disburseTarget.entityId}-${disburseTarget.amount}` : "none"}
        target={disburseTarget}
        onClose={() => setDisburseTarget(null)}
      />
      <RecordCodDepositModal
        key={codTarget ? `${codTarget.riderId}-${codTarget.pendingCash}` : "cod-none"}
        target={codTarget}
        onClose={() => setCodTarget(null)}
      />
    </div>
  );
}


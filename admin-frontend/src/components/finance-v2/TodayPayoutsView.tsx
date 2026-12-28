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
  RefreshCw,
  Truck,
} from "lucide-react";

import {
  fetchFinanceV2TodayPayouts,
  type FinancePartnerRosterRow,
  type FinanceRiderRosterRow,
  type FinanceV2Filters,
} from "@/api/finance-v2";
import { PageHeaderBar, PanelCard, TappableKpiTile } from "@/components/layout/PagePrimitives";
import { AnimatedCounter } from "@/components/ui/AnimatedCounter";
import { useStaffPermissions } from "@/lib/rbac";
import { DEFAULT_FINANCE_FILTERS, FinanceGlobalFilterBar } from "./FinanceGlobalFilterBar";
import { downloadFinanceCsv, formatExactInr } from "./kpiMeta";
import {
  CycleStatusBadge,
  DisburseUtrModal,
  RecordCodDepositModal,
  type CodDepositTarget,
  type DisburseTarget,
} from "./PayoutModals";

export function TodayPayoutsView({
  standalone = false,
  initialFilters,
}: {
  standalone?: boolean;
  initialFilters?: Partial<FinanceV2Filters>;
}) {
  const navigate = useNavigate();
  const { canPay } = useStaffPermissions();
  const allowPay = canPay("finance-engine");
  const [filters, setFilters] = useState<FinanceV2Filters>({
    ...DEFAULT_FINANCE_FILTERS,
    ...initialFilters,
    timeframe: initialFilters?.timeframe || "all",
    city: initialFilters?.city || "all",
    area: initialFilters?.area || "all",
    pincode: initialFilters?.pincode || "all",
    partnerTrack: initialFilters?.partnerTrack || "all",
    paymentMode: initialFilters?.paymentMode || "all",
    dateFrom: initialFilters?.dateFrom || "",
    dateTo: initialFilters?.dateTo || "",
  });
  const [tab, setTab] = useState<"partners" | "riders" | "accruing" | "settled">("partners");
  const [disburseTarget, setDisburseTarget] = useState<DisburseTarget | null>(null);
  const [codTarget, setCodTarget] = useState<CodDepositTarget | null>(null);

  const query = useQuery({
    queryKey: ["finance-v2", "today-payouts", filters],
    queryFn: () => fetchFinanceV2TodayPayouts(filters),
    placeholderData: keepPreviousData,
  });

  const d = query.data;
  const s = d?.summary;
  const partnersDue: FinancePartnerRosterRow[] = d?.partnersDue || [];
  const ridersDue: FinanceRiderRosterRow[] = d?.ridersDue || [];
  const partnersAccruing: FinancePartnerRosterRow[] = d?.partnersAccruing || [];
  const ridersAccruing: FinanceRiderRosterRow[] = d?.ridersAccruing || [];
  const settledToday = d?.settledToday || [];

  const handleExportQueueCsv = () => {
    const stamp = d?.todayYmd || new Date().toISOString().slice(0, 10);
    downloadFinanceCsv(
      `QuickPress_Today_Payouts_Batch_${stamp}.csv`,
      [
        "Role",
        "Entity ID",
        "Name",
        "Phone",
        "City",
        "Cycle",
        "Account Holder",
        "Bank Name",
        "Account No",
        "IFSC",
        "UPI ID",
        "Due Today Amount",
        "Accruing In Cycle",
        "Status",
      ],
      [
        ...partnersDue.map((p) => [
          "PARTNER",
          p.partnerId,
          p.businessName,
          p.phone,
          p.city,
          `${p.cycleDays}d Rolling`,
          p.bankDetails.accountHolder,
          p.bankDetails.bankName,
          p.bankDetails.accountNumberMasked,
          p.bankDetails.ifsc,
          p.bankDetails.upiId,
          p.maturedPayable,
          p.accruingPayable,
          p.status,
        ]),
        ...ridersDue.map((r) => [
          "CAPTAIN",
          r.riderId,
          r.riderName,
          r.phone,
          r.city,
          `${r.cycleDays}d T+1`,
          r.bankDetails.accountHolder,
          r.bankDetails.bankName,
          r.bankDetails.accountNumberMasked,
          r.bankDetails.ifsc,
          r.bankDetails.upiId,
          r.maturedPayable,
          r.accruingPayable,
          r.status,
        ]),
      ]
    );
  };

  return (
    <div className="space-y-4">
      <PageHeaderBar
        eyebrow={`${d?.partnerCycleDays ?? 7}-Day Partner Cycle · ${d?.riderCycleDays ?? 1}-Day T+1 Captain Cycle`}
        title={`Today Payouts Disbursal Queue (${d?.todayYmd || "IST"})`}
        actions={
          <>
            {standalone ? (
              <button
                type="button"
                onClick={() =>
                  void navigate({ to: "/finance-engine", search: { tab: "overview" } as any })
                }
                className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
              >
                <ArrowLeft className="size-3.5" />
                <span>Back</span>
              </button>
            ) : null}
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
              disabled={!partnersDue.length && !ridersDue.length}
              onClick={handleExportQueueCsv}
              className="inline-flex items-center gap-1.5 h-8 rounded-lg bg-[#286cf0] hover:bg-[#1f5ad1] px-3 text-xs font-semibold text-white disabled:opacity-40 cursor-pointer"
            >
              <Download className="size-3.5" />
              <span>Export Bank Batch CSV</span>
            </button>
          </>
        }
      />

      <FinanceGlobalFilterBar
        filters={filters}
        onChange={setFilters}
        availableCities={d?.availableCities || []}
        availableAreas={d?.availableAreas || []}
        availablePincodes={d?.availablePincodes || []}
      />

      {/* 5 Equal-Size Today Payout KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
        <TappableKpiTile
          label="Total Due Today"
          icon={<CalendarCheck2 className="size-4" />}
          tone={Number(s?.totalDueToday || 0) > 0 ? "primary" : "default"}
          value={<AnimatedCounter value={Number(s?.totalDueToday || 0)} format="inr" decimals={2} />}
          subtext={`${(s?.partnersDueCount || 0) + (s?.ridersDueCount || 0)} payables ready`}
        />
        <TappableKpiTile
          label="Partners Due Today"
          icon={<Building2 className="size-4" />}
          active={tab === "partners"}
          value={<AnimatedCounter value={Number(s?.partnerDueToday || 0)} format="inr" decimals={2} />}
          subtext={`${s?.partnersDueCount || 0} stores (7d matured)`}
          onClick={() => setTab("partners")}
        />
        <TappableKpiTile
          label="Captains Due Today"
          icon={<Truck className="size-4" />}
          active={tab === "riders"}
          value={<AnimatedCounter value={Number(s?.riderDueToday || 0)} format="inr" decimals={2} />}
          subtext={`${s?.ridersDueCount || 0} riders (1d T+1 matured)`}
          onClick={() => setTab("riders")}
        />
        <TappableKpiTile
          label="Still In Cycle"
          icon={<Clock className="size-4" />}
          active={tab === "accruing"}
          value={
            <AnimatedCounter
              value={Number(s?.partnerAccruing || 0) + Number(s?.riderAccruing || 0)}
              format="inr"
              decimals={2}
            />
          }
          subtext={`Partner ₹${Number(s?.partnerAccruing || 0).toFixed(0)} · Rider ₹${Number(s?.riderAccruing || 0).toFixed(0)}`}
          onClick={() => setTab("accruing")}
        />
        <TappableKpiTile
          label="Settled Today (UTR)"
          icon={<CheckCircle2 className="size-4" />}
          active={tab === "settled"}
          value={<AnimatedCounter value={Number(s?.settledTodayAmount || 0)} format="inr" decimals={2} />}
          subtext={`${s?.settledTodayCount || 0} bank disbursals today`}
          onClick={() => setTab("settled")}
        />
      </div>

      {/* Queue Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-[#e5e5e5] pb-2.5">
        {[
          { id: "partners", label: `Partners Due Today (${partnersDue.length})` },
          { id: "riders", label: `Captains Due Today (${ridersDue.length})` },
          {
            id: "accruing",
            label: `In Active Cycle (${partnersAccruing.length + ridersAccruing.length})`,
          },
          { id: "settled", label: `Settled Today (${settledToday.length})` },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id as any)}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
              tab === item.id
                ? "bg-[#286cf0] text-white"
                : "bg-white border border-[#e5e5e5] text-[#171717] hover:border-[#d5d7da]"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === "partners" && (
        <PanelCard title="Partner Stores Ready for Payout (7-Day Cycle Matured)">
          {partnersDue.length === 0 ? (
            <div className="p-8 text-center text-xs font-medium text-[#717680]">
              No partners have matured 7-day cycle payables ready today.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#e5e5e5] bg-[#fafafa] text-[#717680] font-semibold">
                  <tr>
                    <th className="py-2.5 px-3">Partner Store</th>
                    <th className="py-2.5 px-3">Bank / UPI Account</th>
                    <th className="py-2.5 px-3 text-right">Matured Orders</th>
                    <th className="py-2.5 px-3 text-right">In 7d Hold</th>
                    <th className="py-2.5 px-3 text-right">Due Today</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e5e5e5]/70">
                  {partnersDue.map((p) => (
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
                      <td className="py-2.5 px-3">
                        <p className="font-semibold text-[#286cf0] hover:underline">
                          {p.businessName}
                        </p>
                        <p className="text-[11px] text-[#717680]">
                          {p.phone || p.partnerId} · {p.city}
                        </p>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px] text-[#171717]">
                        <div>
                          {p.bankDetails.upiId ||
                            `${p.bankDetails.bankName} ${p.bankDetails.accountNumberMasked}`}
                        </div>
                        {p.bankDetails.ifsc ? (
                          <div className="text-[#717680]">IFSC {p.bankDetails.ifsc}</div>
                        ) : null}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-[#717680]">
                        {p.maturedOrderIds.length} orders
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-[#717680]">
                        {formatExactInr(p.accruingPayable)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-[#171717]">
                        {formatExactInr(p.maturedPayable)}
                      </td>
                      <td className="py-2.5 px-3">
                        <CycleStatusBadge
                          status={p.status}
                          cycleDays={p.cycleDays}
                          unlockDate={p.nextUnlockDate}
                        />
                      </td>
                      <td
                        className="py-2.5 px-3 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          disabled={!allowPay}
                          onClick={() =>
                            setDisburseTarget({
                              entityId: p.partnerId,
                              entityType: "partner",
                              name: p.businessName,
                              amount: p.maturedPayable,
                              orderIds: p.maturedOrderIds,
                              notes: `7-Day Partner Payout (${p.maturedOrderIds.length} orders)`,
                            })
                          }
                          className="rounded-lg bg-[#286cf0] hover:bg-[#1f5ad1] disabled:opacity-50 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                        >
                          Settle UTR
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </PanelCard>
      )}

      {tab === "riders" && (
        <PanelCard title="Delivery Captains Ready for Payout (1-Day T+1 Cycle)">
          {ridersDue.length === 0 ? (
            <div className="p-8 text-center text-xs font-medium text-[#717680]">
              No captains have matured daily payouts pending today.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#e5e5e5] bg-[#fafafa] text-[#717680] font-semibold">
                  <tr>
                    <th className="py-2.5 px-3">Captain</th>
                    <th className="py-2.5 px-3">Bank / UPI</th>
                    <th className="py-2.5 px-3 text-right">COD Cash in Hand</th>
                    <th className="py-2.5 px-3 text-right">Matured Trips</th>
                    <th className="py-2.5 px-3 text-right">Due Today</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e5e5e5]/70">
                  {ridersDue.map((r) => (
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
                      <td className="py-2.5 px-3">
                        <p className="font-semibold text-[#286cf0] hover:underline">
                          {r.riderName}
                        </p>
                        <p className="text-[11px] text-[#717680]">
                          {r.phone || r.riderId} · {r.city}
                        </p>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px] text-[#171717]">
                        {r.bankDetails.upiId ||
                          `${r.bankDetails.bankName} ${r.bankDetails.accountNumberMasked}`}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums">
                        <span
                          className={
                            r.codPendingCash > 0 ? "font-semibold text-[#eb4137]" : "text-[#05ac5f]"
                          }
                        >
                          {formatExactInr(r.codPendingCash)}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-[#717680]">
                        {r.maturedOrderIds.length} trips
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-[#171717]">
                        {formatExactInr(r.maturedPayable)}
                      </td>
                      <td className="py-2.5 px-3">
                        <CycleStatusBadge
                          status={r.status}
                          cycleDays={r.cycleDays}
                          unlockDate={r.nextUnlockDate}
                        />
                      </td>
                      <td
                        className="py-2.5 px-3 text-right whitespace-nowrap space-x-1.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {r.codPendingCash > 0 ? (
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
                            className="rounded-lg border border-[#d5d7da] bg-white hover:bg-[#fafafa] disabled:opacity-50 px-2.5 py-1.5 text-[11px] font-semibold text-[#171717] cursor-pointer"
                          >
                            Collect COD
                          </button>
                        ) : null}
                        <button
                          type="button"
                          disabled={!allowPay}
                          onClick={() =>
                            setDisburseTarget({
                              entityId: r.riderId,
                              entityType: "rider",
                              name: r.riderName,
                              amount: r.maturedPayable,
                              orderIds: r.maturedOrderIds,
                              notes: `1-Day Daily Captain Payout (${r.maturedOrderIds.length} trips)`,
                            })
                          }
                          className="rounded-lg bg-[#286cf0] hover:bg-[#1f5ad1] disabled:opacity-50 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                        >
                          Disburse UTR
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </PanelCard>
      )}

      {tab === "accruing" && (
        <PanelCard title="Earnings Locked Inside Active Cycle (Unlocking Next Cycle)">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#e5e5e5] bg-[#fafafa] text-[#717680] font-semibold">
                <tr>
                  <th className="py-2.5 px-3">Role / Name</th>
                  <th className="py-2.5 px-3">City</th>
                  <th className="py-2.5 px-3">Cycle Rule</th>
                  <th className="py-2.5 px-3">Next Unlock Date</th>
                  <th className="py-2.5 px-3 text-right">Locked Amount</th>
                  <th className="py-2.5 px-3 text-right">Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e5e5e5]/70">
                {partnersAccruing.length === 0 && ridersAccruing.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-8 text-center text-[#717680]">
                      No earnings currently locked in cycle.
                    </td>
                  </tr>
                ) : (
                  <>
                    {partnersAccruing.map((p) => (
                      <tr
                        key={`acc-p-${p.partnerId}`}
                        onClick={() =>
                          void navigate({
                            to: "/finance-engine/partner/$partnerId" as any,
                            params: { partnerId: p.partnerId } as any,
                          })
                        }
                        className="hover:bg-[#fafafa] cursor-pointer"
                      >
                        <td className="py-2.5 px-3 font-semibold text-[#171717]">
                          Partner · {p.businessName}
                        </td>
                        <td className="py-2.5 px-3 text-[#717680]">{p.city}</td>
                        <td className="py-2.5 px-3 text-[#717680]">{p.cycleDays}-Day Rolling</td>
                        <td className="py-2.5 px-3 font-mono text-[#286cf0]">
                          {p.nextUnlockDate || "—"}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-[#171717]">
                          {formatExactInr(p.accruingPayable)}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <ExternalLink className="size-3.5 inline text-[#286cf0]" />
                        </td>
                      </tr>
                    ))}
                    {ridersAccruing.map((r) => (
                      <tr
                        key={`acc-r-${r.riderId}`}
                        onClick={() =>
                          void navigate({
                            to: "/finance-engine/rider/$riderId" as any,
                            params: { riderId: r.riderId } as any,
                          })
                        }
                        className="hover:bg-[#fafafa] cursor-pointer"
                      >
                        <td className="py-2.5 px-3 font-semibold text-[#171717]">
                          Captain · {r.riderName}
                        </td>
                        <td className="py-2.5 px-3 text-[#717680]">{r.city}</td>
                        <td className="py-2.5 px-3 text-[#717680]">{r.cycleDays}-Day T+1</td>
                        <td className="py-2.5 px-3 font-mono text-[#286cf0]">
                          {r.nextUnlockDate || "—"}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-[#171717]">
                          {formatExactInr(r.accruingPayable)}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <ExternalLink className="size-3.5 inline text-[#286cf0]" />
                        </td>
                      </tr>
                    ))}
                  </>
                )}
              </tbody>
            </table>
          </div>
        </PanelCard>
      )}

      {tab === "settled" && (
        <PanelCard title={`Disbursals Settled Today (${d?.todayYmd || "IST"})`}>
          {settledToday.length === 0 ? (
            <div className="p-8 text-center text-xs font-medium text-[#717680]">
              No UTR payouts disbursed today yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#e5e5e5] bg-[#fafafa] text-[#717680] font-semibold">
                  <tr>
                    <th className="py-2.5 px-3">Role / Entity</th>
                    <th className="py-2.5 px-3">Mode</th>
                    <th className="py-2.5 px-3">UTR Reference</th>
                    <th className="py-2.5 px-3">Timestamp</th>
                    <th className="py-2.5 px-3 text-right">Amount Paid</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e5e5e5]/70">
                  {settledToday.map((st) => (
                    <tr key={st.id} className="hover:bg-[#fafafa]">
                      <td className="py-2.5 px-3 font-semibold text-[#171717]">
                        {st.entityType.toUpperCase()} · {st.name}
                      </td>
                      <td className="py-2.5 px-3 text-[#717680]">{st.mode}</td>
                      <td className="py-2.5 px-3 font-mono text-[#171717]">{st.utr}</td>
                      <td className="py-2.5 px-3 font-mono text-[#717680]">
                        {st.paidAt.slice(0, 19).replace("T", " ")}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-[#05ac5f]">
                        {formatExactInr(st.amount)}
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


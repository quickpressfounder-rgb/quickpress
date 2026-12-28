import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowLeft,
  Building2,
  CalendarCheck2,
  Download,
  ExternalLink,
  RefreshCw,
  Truck,
  Wallet,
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
  const [scope, setScope] = useState<"strict_today" | "all_matured">("strict_today");
  const [tab, setTab] = useState<"partners" | "riders">("partners");
  const [disburseTarget, setDisburseTarget] = useState<DisburseTarget | null>(null);
  const [codTarget, setCodTarget] = useState<CodDepositTarget | null>(null);

  const query = useQuery({
    queryKey: ["finance-v2", "today-payouts", filters, scope],
    queryFn: () => fetchFinanceV2TodayPayouts(filters, scope),
    placeholderData: keepPreviousData,
  });

  const d = query.data;
  const s = d?.summary;
  const partnersDue: FinancePartnerRosterRow[] = d?.partnersDue || [];
  const ridersDue: FinanceRiderRosterRow[] = d?.ridersDue || [];

  const getQueueAmount = (row: FinancePartnerRosterRow | FinanceRiderRosterRow) =>
    Number(
      row.queuePayableAmount ??
        (scope === "strict_today" ? row.dueStrictlyToday : row.maturedPayable) ??
        0
    );

  const getQueueOrderIds = (row: FinancePartnerRosterRow | FinanceRiderRosterRow) =>
    row.queueOrderIds ??
    (scope === "strict_today" ? row.dueStrictlyTodayOrderIds : row.maturedOrderIds) ??
    row.maturedOrderIds ??
    [];

  const handleExportQueueCsv = () => {
    const stamp = d?.todayYmd || new Date().toISOString().slice(0, 10);
    downloadFinanceCsv(
      `QuickPress_Today_Payouts_${scope}_${stamp}.csv`,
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
        "Due Amount (Queued)",
        "Overdue Backlog",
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
          getQueueAmount(p),
          p.overdueBacklog ?? 0,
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
          getQueueAmount(r),
          r.overdueBacklog ?? 0,
          r.status,
        ]),
      ]
    );
  };

  return (
    <div className="space-y-4">
      <PageHeaderBar
        eyebrow={`${d?.partnerCycleDays ?? 7}-Day Partner · ${d?.riderCycleDays ?? 1}-Day T+1 Captain Schedule`}
        title={`Today Due Payouts (${d?.todayYmd || "IST"})`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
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

            {/* Strict Today vs Overdue Included Toggle */}
            <div className="inline-flex items-center rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-0.5">
              <button
                type="button"
                onClick={() => setScope("strict_today")}
                className={`h-7 rounded-md px-2.5 text-xs font-semibold cursor-pointer ${
                  scope === "strict_today"
                    ? "bg-white text-[#286cf0] shadow-xs border border-[#e5e5e5]"
                    : "text-[#717680] hover:text-[#171717]"
                }`}
              >
                Today Only ({d?.todayYmd || "Today"})
              </button>
              <button
                type="button"
                onClick={() => setScope("all_matured")}
                className={`h-7 rounded-md px-2.5 text-xs font-semibold cursor-pointer ${
                  scope === "all_matured"
                    ? "bg-white text-[#286cf0] shadow-xs border border-[#e5e5e5]"
                    : "text-[#717680] hover:text-[#171717]"
                }`}
              >
                Today + Overdue ({formatExactInr(s?.overdueBacklogAmount || 0)})
              </button>
            </div>

            <button
              type="button"
              onClick={() =>
                void navigate({ to: "/finance-engine", search: { tab: "settlements" } as any })
              }
              className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
            >
              <Wallet className="size-3.5 text-[#286cf0]" />
              <span>Full Payouts &amp; Vault</span>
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
              disabled={!partnersDue.length && !ridersDue.length}
              onClick={handleExportQueueCsv}
              className="inline-flex items-center gap-1.5 h-8 rounded-lg bg-[#286cf0] hover:bg-[#1f5ad1] px-3 text-xs font-semibold text-white disabled:opacity-40 cursor-pointer"
            >
              <Download className="size-3.5" />
              <span>Export Bank CSV</span>
            </button>
          </div>
        }
      />

      <FinanceGlobalFilterBar
        filters={filters}
        onChange={setFilters}
        availableCities={d?.availableCities || []}
        availableAreas={d?.availableAreas || []}
        availablePincodes={d?.availablePincodes || []}
      />

      {/* 4 Clean Today-Focused KPI Tiles */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <TappableKpiTile
          label={scope === "strict_today" ? "Strictly Due Today" : "Total Due (Today + Overdue)"}
          icon={<CalendarCheck2 className="size-4" />}
          tone={Number(s?.totalDueToday || 0) > 0 ? "primary" : "default"}
          value={<AnimatedCounter value={Number(s?.totalDueToday || 0)} format="inr" decimals={2} />}
          subtext={`${(s?.partnersDueCount || 0) + (s?.ridersDueCount || 0)} payables unlocking ${
            scope === "strict_today" ? `on ${d?.todayYmd || "today"}` : "including prior arrears"
          }`}
        />
        <TappableKpiTile
          label="Partners Due Today"
          icon={<Building2 className="size-4" />}
          active={tab === "partners"}
          value={<AnimatedCounter value={Number(s?.partnerDueToday || 0)} format="inr" decimals={2} />}
          subtext={`${s?.partnersDueCount || 0} stores (7d unlock)`}
          onClick={() => setTab("partners")}
        />
        <TappableKpiTile
          label="Captains Due Today"
          icon={<Truck className="size-4" />}
          active={tab === "riders"}
          value={<AnimatedCounter value={Number(s?.riderDueToday || 0)} format="inr" decimals={2} />}
          subtext={`${s?.ridersDueCount || 0} captains (1d T+1 unlock)`}
          onClick={() => setTab("riders")}
        />
        <TappableKpiTile
          label="Prior-Day Overdue Arrears"
          icon={<AlertCircle className="size-4" />}
          tone={Number(s?.overdueBacklogAmount || 0) > 0 ? "warning" : "default"}
          active={scope === "all_matured"}
          value={
            <AnimatedCounter
              value={Number(s?.overdueBacklogAmount || 0)}
              format="inr"
              decimals={2}
            />
          }
          subtext={
            Number(s?.overdueBacklogAmount || 0) > 0
              ? `${(s?.overduePartnerCount || 0) + (s?.overdueRiderCount || 0)} unpaid prior-day entities (tap to toggle)`
              : "Zero prior-day unpaid backlog"
          }
          onClick={() =>
            setScope((prev) => (prev === "strict_today" ? "all_matured" : "strict_today"))
          }
        />
      </div>

      {/* Role Queue Tabs (Strictly Partners Due & Captains Due) */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e5e5e5] pb-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: "partners", label: `Partners Due (${partnersDue.length})` },
            { id: "riders", label: `Captains Due (${ridersDue.length})` },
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

        <button
          type="button"
          onClick={() =>
            void navigate({ to: "/finance-engine", search: { tab: "settlements" } as any })
          }
          className="inline-flex items-center gap-1 text-xs font-medium text-[#286cf0] hover:underline cursor-pointer"
        >
          <span>View Future 7d/1d Cycle &amp; All Payables in Payouts &amp; Vault</span>
          <ExternalLink className="size-3" />
        </button>
      </div>

      {tab === "partners" && (
        <PanelCard
          title={
            scope === "strict_today"
              ? `Partners Unlocking Strictly Today (${d?.todayYmd || "IST"})`
              : "All Matured Partner Payables Ready for Disbursal (Today + Overdue)"
          }
        >
          {partnersDue.length === 0 ? (
            <div className="p-8 text-center space-y-2 text-xs font-medium text-[#717680]">
              <p>
                No partner payouts unlock on {d?.todayYmd || "today"} under the{" "}
                {d?.partnerCycleDays ?? 7}-day cycle.
              </p>
              {Number(s?.overdueBacklogAmount || 0) > 0 && scope === "strict_today" ? (
                <button
                  type="button"
                  onClick={() => setScope("all_matured")}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#d5d7da] bg-[#fafafa] px-3 py-1.5 text-xs font-semibold text-[#286cf0] hover:bg-white cursor-pointer"
                >
                  Show {s?.overduePartnerCount || 0} Partner Overdue Arrears (
                  {formatExactInr(s?.overduePartnerAmount || 0)})
                </button>
              ) : null}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#e5e5e5] bg-[#fafafa] text-[#717680] font-semibold">
                  <tr>
                    <th className="py-2.5 px-3">Partner Store</th>
                    <th className="py-2.5 px-3">Bank / UPI Account</th>
                    <th className="py-2.5 px-3 text-right">Orders Due</th>
                    <th className="py-2.5 px-3 text-right">Overdue Prior</th>
                    <th className="py-2.5 px-3 text-right">
                      {scope === "strict_today" ? "Due Today" : "Total Matured"}
                    </th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e5e5e5]/70">
                  {partnersDue.map((p) => {
                    const qAmt = getQueueAmount(p);
                    const qOids = getQueueOrderIds(p);
                    return (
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
                          {qOids.length} orders
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-amber-700">
                          {formatExactInr(p.overdueBacklog || 0)}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-[#171717]">
                          {formatExactInr(qAmt)}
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
                            disabled={!allowPay || qAmt <= 0.01}
                            onClick={() =>
                              setDisburseTarget({
                                entityId: p.partnerId,
                                entityType: "partner",
                                name: p.businessName,
                                amount: qAmt,
                                orderIds: qOids,
                                notes: `7-Day Partner Payout (${qOids.length} orders)`,
                              })
                            }
                            className="rounded-lg bg-[#286cf0] hover:bg-[#1f5ad1] disabled:opacity-50 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                          >
                            Settle UTR
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </PanelCard>
      )}

      {tab === "riders" && (
        <PanelCard
          title={
            scope === "strict_today"
              ? `Delivery Captains Unlocking Strictly Today (${d?.todayYmd || "IST"})`
              : "All Matured Delivery Captain Payables Ready for Disbursal (Today + Overdue)"
          }
        >
          {ridersDue.length === 0 ? (
            <div className="p-8 text-center space-y-2 text-xs font-medium text-[#717680]">
              <p>No captains unlock strictly on {d?.todayYmd || "today"}.</p>
              {Number(s?.overdueRiderAmount || 0) > 0 && scope === "strict_today" ? (
                <button
                  type="button"
                  onClick={() => setScope("all_matured")}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#d5d7da] bg-[#fafafa] px-3 py-1.5 text-xs font-semibold text-[#286cf0] hover:bg-white cursor-pointer"
                >
                  Show {s?.overdueRiderCount || 0} Captain Overdue Arrears (
                  {formatExactInr(s?.overdueRiderAmount || 0)})
                </button>
              ) : null}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#e5e5e5] bg-[#fafafa] text-[#717680] font-semibold">
                  <tr>
                    <th className="py-2.5 px-3">Captain</th>
                    <th className="py-2.5 px-3">Bank / UPI</th>
                    <th className="py-2.5 px-3 text-right">COD Cash in Hand</th>
                    <th className="py-2.5 px-3 text-right">Trips Due</th>
                    <th className="py-2.5 px-3 text-right">Overdue Prior</th>
                    <th className="py-2.5 px-3 text-right">
                      {scope === "strict_today" ? "Due Today" : "Total Matured"}
                    </th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e5e5e5]/70">
                  {ridersDue.map((r) => {
                    const qAmt = getQueueAmount(r);
                    const qOids = getQueueOrderIds(r);
                    return (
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
                          {qOids.length} trips
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-amber-700">
                          {formatExactInr(r.overdueBacklog || 0)}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-[#171717]">
                          {formatExactInr(qAmt)}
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
                            disabled={!allowPay || qAmt <= 0.01}
                            onClick={() =>
                              setDisburseTarget({
                                entityId: r.riderId,
                                entityType: "rider",
                                name: r.riderName,
                                amount: qAmt,
                                orderIds: qOids,
                                notes: `1-Day Daily Captain Payout (${qOids.length} trips)`,
                              })
                            }
                            className="rounded-lg bg-[#286cf0] hover:bg-[#1f5ad1] disabled:opacity-50 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                          >
                            Disburse UTR
                          </button>
                        </td>
                      </tr>
                    );
                  })}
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

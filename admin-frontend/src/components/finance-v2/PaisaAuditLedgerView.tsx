import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  RefreshCw,
  Search,
  X,
} from "lucide-react";

import {
  fetchFinanceV2OrderAudit,
  type FinanceOrderAuditRow,
  type FinanceV2Filters,
} from "@/api/finance-v2";
import { PageHeaderBar, PanelCard } from "@/components/layout/PagePrimitives";
import { DEFAULT_FINANCE_FILTERS, FinanceGlobalFilterBar } from "./FinanceGlobalFilterBar";
import { downloadFinanceCsv, formatExactInr } from "./kpiMeta";

export function PaisaAuditLedgerView() {
  const navigate = useNavigate();
  const [filters, setFilters] = useState<FinanceV2Filters>(DEFAULT_FINANCE_FILTERS);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [onlyUnbalanced, setOnlyUnbalanced] = useState(false);
  const [includeRefunded, setIncludeRefunded] = useState(true);
  const [selectedOrder, setSelectedOrder] = useState<FinanceOrderAuditRow | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 220);
    return () => clearTimeout(t);
  }, [search]);

  const auditQuery = useQuery({
    queryKey: ["finance-v2", "order-audit", filters, debouncedSearch, onlyUnbalanced],
    queryFn: () => fetchFinanceV2OrderAudit(filters, debouncedSearch, onlyUnbalanced, 300),
    placeholderData: keepPreviousData,
  });

  const data = auditQuery.data;
  const summary = data?.summary;
  const allRows: FinanceOrderAuditRow[] = data?.rows || [];
  const rows: FinanceOrderAuditRow[] = includeRefunded
    ? allRows
    : allRows.filter((r) => !r.isRefunded);

  const handleExportAuditCsv = () => {
    if (!rows.length) return;
    downloadFinanceCsv(
      `QuickPress_Paisa_Order_Audit_${new Date().toISOString().slice(0, 10)}.csv`,
      [
        "Order Code",
        "Date (IST)",
        "Status",
        "Realized",
        "City",
        "Area",
        "Pincode",
        "Customer",
        "Partner",
        "GST Reg Store",
        "Captain",
        "Own Fleet",
        "Mode",
        "Payment Ref",
        "Items Subtotal",
        "Delivery Fee",
        "Platform Fee",
        "Laundry GST",
        "Delivery GST",
        "Platform Fee GST",
        "Discounts Total",
        "Coupon Discount",
        "Extra Discount",
        "Other Subsidy",
        "Waived Surge",
        "Customer Paid",
        "Commission %",
        "Platform Commission",
        "Commission GST",
        "Sec 52 TCS",
        "Sec 194-O TDS",
        "Partner Net Payout",
        "Partner Settled",
        "Partner Pending",
        "Partner UTR",
        "Rider Net Payout",
        "Rider Settled",
        "Rider Pending",
        "Rider UTR",
        "QP Service GST",
        "Partner GSTR-1 Pass-Through",
        "QP Tax Held Total",
        "Gateway Fee",
        "Delivery Subsidy",
        "Platform Gross Margin",
        "Platform Net Margin",
        "Variance",
        "Balanced",
      ],
      rows.map((r) => [
        r.orderCode,
        r.date,
        r.status,
        r.isRealized ? "YES" : "NO",
        r.city,
        r.area,
        r.pincode,
        r.customerName,
        r.partnerName,
        r.isGstRegisteredPartner ? "REG" : "UNREG",
        r.riderName,
        r.usesOwnRiders ? "OWN" : "QP_CAPTAIN",
        r.paymentMode,
        r.paymentRef,
        r.itemsSubtotal,
        r.deliveryFee,
        r.platformFee,
        r.laundryGst,
        r.deliveryGst,
        r.platformFeeGst,
        r.discountTotal,
        r.couponDiscount,
        r.extraDiscount ?? r.memberDiscount + r.instantDiscount,
        r.otherDiscount ?? r.deliverySubsidy,
        r.waivedSurgeAmount ?? 0,
        r.customerPaid,
        r.commissionRatePct,
        r.platformCommission,
        r.commissionGst,
        r.tcs,
        r.tds,
        r.partnerNetPayout,
        r.partnerSettledAmount,
        r.partnerPendingAmount,
        r.partnerUtr,
        r.riderNetPayout,
        r.riderSettledAmount,
        r.riderPendingAmount,
        r.riderUtr,
        r.quickpressServiceGst,
        r.partnerPassThroughGst,
        r.quickpressTaxHeld,
        r.gatewayFee,
        r.deliverySubsidy,
        r.platformGrossMargin ?? r.platformNetMargin,
        r.platformNetMargin,
        r.reconciliationVariance,
        r.isBalanced ? "BALANCED" : "MISMATCH",
      ])
    );
  };

  const isZeroVariance =
    Math.abs(Number(summary?.totalVariance || 0)) < 0.01 &&
    (summary?.unbalancedOrdersCount || 0) === 0;

  return (
    <div className="space-y-4">
      <PageHeaderBar
        eyebrow="CA-Grade Verification"
        title="Paisa-by-Paisa Order Audit"
        actions={
          <>
            <button
              type="button"
              onClick={() => void auditQuery.refetch()}
              className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
            >
              <RefreshCw
                className={`size-3.5 ${auditQuery.isFetching ? "animate-spin text-[#286cf0]" : ""}`}
              />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={handleExportAuditCsv}
              disabled={!rows.length}
              className="inline-flex items-center gap-1.5 h-8 rounded-lg bg-[#286cf0] px-3 text-xs font-semibold text-white hover:bg-[#1f5ad1] disabled:opacity-40 cursor-pointer"
            >
              <Download className="size-3.5" />
              <span>Export CA Audit CSV</span>
            </button>
          </>
        }
      />

      <FinanceGlobalFilterBar
        filters={filters}
        onChange={setFilters}
        availableCities={data?.availableCities || []}
        availableAreas={data?.availableAreas || []}
        availablePincodes={data?.availablePincodes || []}
        availablePartners={data?.availablePartners || []}
        availableRiders={data?.availableRiders || []}
      />

      {/* Aggregate Reconciliation Bar */}
      {summary ? (
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
          {[
            { label: "Customer Paid", val: summary.totalCustomerPaid, color: "text-[#171717]" },
            { label: "Partner Net", val: summary.totalPartnerPayout, color: "text-[#171717]" },
            { label: "Captain Net", val: summary.totalRiderPayout, color: "text-[#171717]" },
            { label: "QP Tax Held", val: summary.totalQuickpressTaxHeld, color: "text-amber-700" },
            {
              label: "Partner GSTR-1",
              val: summary.totalPartnerPassThroughGst,
              color: "text-[#717680]",
            },
            { label: "Gateway Fee", val: summary.totalGatewayFee, color: "text-[#717680]" },
            {
              label: "Platform Margin",
              val: summary.totalPlatformNetMargin,
              color:
                Number(summary.totalPlatformNetMargin || 0) >= 0
                  ? "text-[#05ac5f]"
                  : "text-[#eb4137]",
            },
          ].map((box) => (
            <div
              key={box.label}
              className="rounded-lg border border-[#e5e5e5] bg-white px-3 py-2.5"
            >
              <p className="text-[11px] font-medium text-[#717680] truncate">{box.label}</p>
              <p className={`mt-0.5 text-sm font-semibold tabular-nums ${box.color}`}>
                {formatExactInr(box.val)}
              </p>
            </div>
          ))}
        </div>
      ) : null}

      <PanelCard
        title="Order Financial Breakdown"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {summary ? (
              <span
                className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-semibold ${isZeroVariance
                  ? "border-[#05ac5f]/30 bg-[#05ac5f]/8 text-[#048a4c]"
                  : "border-[#eb4137]/30 bg-[#eb4137]/8 text-[#eb4137]"
                  }`}
              >
                {isZeroVariance ? (
                  <CheckCircle2 className="size-3.5" />
                ) : (
                  <AlertTriangle className="size-3.5" />
                )}
                <span>
                  {summary.balancedOrdersCount} balanced · {summary.unbalancedOrdersCount} variance (
                  {formatExactInr(summary.totalVariance)})
                </span>
              </span>
            ) : null}

            <button
              type="button"
              onClick={() => setIncludeRefunded((v) => !v)}
              className={`h-8 rounded-lg border px-2.5 text-xs font-medium cursor-pointer transition-colors ${includeRefunded
                ? "border-[#286cf0]/30 bg-[#286cf0]/8 text-[#286cf0]"
                : "border-[#d5d7da] bg-white text-[#717680] hover:text-[#171717]"
                }`}
            >
              {includeRefunded ? "Include Refunded" : "Refunded Hidden"}
            </button>

            <button
              type="button"
              onClick={() => setOnlyUnbalanced((v) => !v)}
              className={`h-8 rounded-lg border px-2.5 text-xs font-medium cursor-pointer transition-colors ${onlyUnbalanced
                ? "border-[#eb4137] bg-[#eb4137]/8 text-[#eb4137]"
                : "border-[#d5d7da] bg-white text-[#171717] hover:bg-[#fafafa]"
                }`}
            >
              {onlyUnbalanced ? "Showing Mismatches" : "Only Mismatches"}
            </button>

            <div className="relative w-56 sm:w-64">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-[#717680]" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Order #, store, captain, area, UTR..."
                className="h-8 w-full rounded-lg border border-[#d5d7da] bg-white pl-8 pr-3 text-xs text-[#171717] placeholder:text-[#717680] focus:border-[#286cf0] focus:outline-none"
              />
            </div>
          </div>
        }
      >
        {auditQuery.isLoading && !data ? (
          <div className="p-8 text-center text-xs font-medium text-[#717680]">
            Running paisa-by-paisa order reconciliation...
          </div>
        ) : rows.length === 0 ? (
          <div className="p-8 text-center text-xs font-medium text-[#717680]">
            No orders match the selected filters.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#e5e5e5] bg-[#fafafa] text-[#717680] font-semibold">
                <tr>
                  <th className="py-2.5 px-3">Order / Date</th>
                  <th className="py-2.5 px-3">City · Area · PIN</th>
                  <th className="py-2.5 px-3">Mode / Entities</th>
                  <th className="py-2.5 px-3 text-right">Customer Paid</th>
                  <th className="py-2.5 px-3 text-right">Disc (Cpn/Ext/Sub)</th>
                  <th className="py-2.5 px-3 text-right">Partner Net</th>
                  <th className="py-2.5 px-3 text-right">Rider Net</th>
                  <th className="py-2.5 px-3 text-right">QP Tax Held</th>
                  <th className="py-2.5 px-3 text-right">Gateway</th>
                  <th className="py-2.5 px-3 text-right">Gross → Net Margin</th>
                  <th className="py-2.5 px-3 text-right">Proof</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e5e5e5]/70">
                {rows.map((r) => (
                  <tr
                    key={r.orderId}
                    onClick={() => setSelectedOrder(r)}
                    className="hover:bg-[#fafafa] cursor-pointer"
                  >
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <div className="font-mono font-semibold text-[#286cf0]">{r.orderCode}</div>
                      <div className="text-[11px] text-[#717680]">
                        {r.date} · {r.status}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <div className="font-medium text-[#171717]">
                        {r.area} <span className="text-[#717680]">({r.city})</span>
                      </div>
                      <div className="text-[11px] font-mono text-[#717680]">PIN {r.pincode}</div>
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-medium text-[#171717] truncate max-w-[190px]">
                        {r.partnerName}
                      </div>
                      <div className="text-[11px] text-[#717680] truncate max-w-[190px]">
                        {r.paymentMode.toUpperCase()} · {r.usesOwnRiders ? "Own Fleet" : r.riderName}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-[#171717]">
                      <div>{formatExactInr(r.customerPaid)}</div>
                      {r.isRefunded ? (
                        <div className="text-[10px] font-semibold text-[#eb4137]">
                          REFUNDED {formatExactInr(r.refundAmount || 0)}
                        </div>
                      ) : null}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums">
                      {(() => {
                        const cpn = Number(r.couponDiscount || 0);
                        const ext = Number(r.extraDiscount ?? r.memberDiscount + r.instantDiscount);
                        const sub = Number(r.otherDiscount ?? r.deliverySubsidy ?? 0);
                        const tot = cpn + ext + sub;
                        if (tot <= 0.005) {
                          return <span className="text-[#717680]">₹0.00</span>;
                        }
                        return (
                          <div>
                            <div className="font-medium text-[#171717]">-{formatExactInr(tot)}</div>
                            <div className="text-[10px] text-[#717680]">
                              {cpn > 0 ? `Cpn ${formatExactInr(cpn)} ` : ""}
                              {ext > 0 ? `Ext ${formatExactInr(ext)} ` : ""}
                              {sub > 0 ? `Sub ${formatExactInr(sub)}` : ""}
                            </div>
                          </div>
                        );
                      })()}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums">
                      <div className="font-medium text-[#171717]">
                        {formatExactInr(r.partnerNetPayout)}
                      </div>
                      {r.partnerPendingAmount > 0.01 ? (
                        <div className="text-[10px] text-amber-700">
                          Pend {formatExactInr(r.partnerPendingAmount)}
                        </div>
                      ) : r.partnerSettledAmount > 0.01 ? (
                        <div className="text-[10px] text-[#05ac5f]">Paid</div>
                      ) : null}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums text-[#171717]">
                      {formatExactInr(r.riderNetPayout)}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums">
                      <div className="text-[#171717]">{formatExactInr(r.quickpressTaxHeld)}</div>
                      {r.partnerPassThroughGst > 0 ? (
                        <div className="text-[10px] text-[#717680]">
                          GSTR-1 {formatExactInr(r.partnerPassThroughGst)}
                        </div>
                      ) : null}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums text-[#717680]">
                      {formatExactInr(r.gatewayFee)}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums">
                      <div
                        className={`font-semibold ${r.platformNetMargin >= 0 ? "text-[#05ac5f]" : "text-[#eb4137]"
                          }`}
                      >
                        {formatExactInr(r.platformNetMargin)}
                      </div>
                      {typeof r.platformGrossMargin === "number" &&
                        Math.abs(r.platformGrossMargin - r.platformNetMargin) > 0.01 ? (
                        <div className="text-[10px] text-[#717680]">
                          Gross {formatExactInr(r.platformGrossMargin)}
                        </div>
                      ) : null}
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      {r.isBalanced ? (
                        <span className="inline-flex items-center gap-1 rounded-md border border-[#05ac5f]/30 bg-[#05ac5f]/8 px-2 py-0.5 text-[11px] font-semibold text-[#048a4c]">
                          ₹0.00
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-md border border-[#eb4137]/30 bg-[#eb4137]/8 px-2 py-0.5 text-[11px] font-semibold text-[#eb4137]">
                          {formatExactInr(r.reconciliationVariance)}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </PanelCard>

      {/* Slide-Over Order Paisa Breakdown Drawer */}
      {selectedOrder ? (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/35"
          onClick={() => setSelectedOrder(null)}
        >
          <div
            className="h-full w-full max-w-xl bg-white border-l border-[#e5e5e5] flex flex-col shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#e5e5e5] px-5 py-4">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#286cf0]">
                  Paisa-by-Paisa Audit Slip
                </p>
                <h3 className="text-base font-semibold text-[#171717]">
                  {selectedOrder.orderCode} · {selectedOrder.customerName}
                </h3>
                <p className="text-xs text-[#717680]">
                  {selectedOrder.city} · {selectedOrder.area} · PIN {selectedOrder.pincode} ·{" "}
                  {selectedOrder.date}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedOrder(null)}
                className="flex size-8 items-center justify-center rounded-lg border border-[#d5d7da] text-[#717680] hover:text-[#171717] cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
              {/* Block 1: Customer Bill */}
              <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-4 space-y-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#717680] pb-1 border-b border-[#e5e5e5]">
                  1. Customer Bill &amp; Earned Collection
                </p>
                <AuditLine label="Garment Care Items Subtotal" val={selectedOrder.itemsSubtotal} />
                <AuditLine label="Customer Delivery Fee" val={selectedOrder.deliveryFee} />
                <AuditLine label="Platform Fee" val={selectedOrder.platformFee} />
                <AuditLine
                  label={
                    selectedOrder.isGstRegisteredPartner
                      ? "Laundry GST (18% — Reg. Partner GSTR-1)"
                      : "Laundry GST (Sec 9(5) Unreg. Store)"
                  }
                  val={selectedOrder.laundryGst}
                />
                <AuditLine label="Delivery GST" val={selectedOrder.deliveryGst} />
                <AuditLine label="Platform Fee GST (18%)" val={selectedOrder.platformFeeGst} />
                <AuditLine label="Coupon Discount" val={-selectedOrder.couponDiscount} negative />
                <AuditLine
                  label="Extra Discount (VIP Member / Instant)"
                  val={-(selectedOrder.extraDiscount ?? selectedOrder.memberDiscount + selectedOrder.instantDiscount)}
                  negative
                />
                {Number(selectedOrder.waivedSurgeAmount || 0) > 0 ? (
                  <AuditLine label="Surge / Rush Fee Waived (Plus)" val={0} />
                ) : null}
                <div className="flex justify-between pt-2 border-t border-[#e5e5e5] font-semibold text-[#171717]">
                  <span>Total Customer Paid ({selectedOrder.paymentMode.toUpperCase()})</span>
                  <span className="tabular-nums">{formatExactInr(selectedOrder.customerPaid)}</span>
                </div>
              </div>

              {/* Block 2: Partner Settlement */}
              <div className="rounded-lg border border-[#e5e5e5] bg-white p-4 space-y-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#717680] pb-1 border-b border-[#e5e5e5]">
                  2. Partner Store Settlement — {selectedOrder.partnerName}
                </p>
                <AuditLine label="Items Base Value" val={selectedOrder.itemsSubtotal} />
                {selectedOrder.partnerPassThroughGst > 0 ? (
                  <AuditLine
                    label="Partner GSTR-1 GST Pass-Through"
                    val={selectedOrder.partnerPassThroughGst}
                  />
                ) : null}
                <AuditLine
                  label={`Platform Commission (${selectedOrder.commissionRatePct}%)`}
                  val={-selectedOrder.platformCommission}
                  negative
                />
                <AuditLine label="GST on Commission (18%)" val={-selectedOrder.commissionGst} negative />
                <AuditLine label="Sec 52 TCS" val={-selectedOrder.tcs} negative />
                <AuditLine label="Sec 194-O TDS" val={-selectedOrder.tds} negative />
                <div className="flex justify-between pt-2 border-t border-[#e5e5e5] font-semibold text-[#171717]">
                  <span>Partner Net Payable</span>
                  <span className="tabular-nums">
                    {formatExactInr(selectedOrder.partnerNetPayout)}
                  </span>
                </div>
                <div className="flex justify-between text-[11px] text-[#717680] pt-1">
                  <span>
                    Settled: <strong className="text-[#05ac5f]">{formatExactInr(selectedOrder.partnerSettledAmount)}</strong> · Pending:{" "}
                    <strong className="text-amber-700">{formatExactInr(selectedOrder.partnerPendingAmount)}</strong>
                  </span>
                  <span className="font-mono">{selectedOrder.partnerUtr || "No UTR yet"}</span>
                </div>
              </div>

              {/* Block 3: Rider Split */}
              <div className="rounded-lg border border-[#e5e5e5] bg-white p-4 space-y-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#717680] pb-1 border-b border-[#e5e5e5]">
                  3. Delivery Captain — {selectedOrder.usesOwnRiders ? "Store Own-Rider Fleet" : selectedOrder.riderName}
                </p>
                <div className="flex justify-between font-semibold text-[#171717]">
                  <span>Captain Net Payout</span>
                  <span className="tabular-nums">
                    {formatExactInr(selectedOrder.riderNetPayout)}
                  </span>
                </div>
                <div className="flex justify-between text-[11px] text-[#717680]">
                  <span>
                    Settled: <strong className="text-[#05ac5f]">{formatExactInr(selectedOrder.riderSettledAmount)}</strong> · Pending:{" "}
                    <strong className="text-amber-700">{formatExactInr(selectedOrder.riderPendingAmount)}</strong>
                  </span>
                  <span className="font-mono">{selectedOrder.riderUtr || "No UTR yet"}</span>
                </div>
              </div>

              {/* Block 4: Government Statutory Tax & Gateway */}
              <div className="rounded-lg border border-[#e5e5e5] bg-white p-4 space-y-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#717680] pb-1 border-b border-[#e5e5e5]">
                  4. Statutory Tax Remitted by QuickPress
                </p>
                <AuditLine
                  label="Sec 9(5) Unreg. Service GST"
                  val={selectedOrder.quickpressServiceGst}
                />
                <AuditLine label="Platform Fee GST (18%)" val={selectedOrder.platformFeeGst} />
                <AuditLine label="Delivery GST" val={selectedOrder.deliveryGst} />
                <AuditLine label="Commission GST (18%)" val={selectedOrder.commissionGst} />
                <AuditLine label="Sec 52 TCS Deducted" val={selectedOrder.tcs} />
                <AuditLine label="Sec 194-O TDS Deducted" val={selectedOrder.tds} />
                <div className="flex justify-between pt-2 border-t border-[#e5e5e5] font-semibold text-[#171717]">
                  <span>Total QuickPress Tax Held</span>
                  <span className="tabular-nums">
                    {formatExactInr(selectedOrder.quickpressTaxHeld)}
                  </span>
                </div>
                <AuditLine label="Razorpay / Gateway MDR Fee" val={selectedOrder.gatewayFee} />
                <AuditLine label="Platform Delivery Subsidy" val={selectedOrder.otherDiscount ?? selectedOrder.deliverySubsidy} />
                {typeof selectedOrder.platformGrossMargin === "number" ? (
                  <AuditLine label="Platform Gross Operating Margin" val={selectedOrder.platformGrossMargin} />
                ) : null}
              </div>

              {/* Block 5: Zero-Sum Proof */}
              <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[#171717]">Zero-Sum Proof Summary</span>
                  <span
                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${selectedOrder.isBalanced
                      ? "border-[#05ac5f]/30 bg-[#05ac5f]/8 text-[#048a4c]"
                      : "border-[#eb4137]/30 bg-[#eb4137]/8 text-[#eb4137]"
                      }`}
                  >
                    Variance {formatExactInr(selectedOrder.reconciliationVariance)}
                  </span>
                </div>
                <p className="text-[11px] text-[#717680] leading-relaxed">
                  {formatExactInr(selectedOrder.customerPaid)} Customer Paid ={" "}
                  {formatExactInr(selectedOrder.partnerNetPayout)} Partner +{" "}
                  {formatExactInr(selectedOrder.riderNetPayout)} Rider +{" "}
                  {formatExactInr(selectedOrder.quickpressTaxHeld)} QP Tax Held +{" "}
                  {formatExactInr(selectedOrder.gatewayFee)} Gateway +{" "}
                  <strong
                    className={
                      selectedOrder.platformNetMargin >= 0 ? "text-[#05ac5f]" : "text-[#eb4137]"
                    }
                  >
                    {formatExactInr(selectedOrder.platformNetMargin)} Platform Margin
                  </strong>
                </p>
                {Math.abs(Number(selectedOrder.snapshotVariance || 0)) > 0.01 ? (
                  <p className="text-[11px] text-amber-700">
                    Historical snapshot variance note:{" "}
                    {formatExactInr(selectedOrder.snapshotVariance)}
                  </p>
                ) : null}
              </div>
            </div>

            <div className="border-t border-[#e5e5e5] px-5 py-3 flex items-center justify-between bg-[#fafafa]">
              <button
                type="button"
                onClick={() => setSelectedOrder(null)}
                className="h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  const code = selectedOrder.orderCode || selectedOrder.orderId;
                  void navigate({ to: `/orders?inspect=${encodeURIComponent(code)}` as any });
                }}
                className="inline-flex items-center gap-1.5 h-8 rounded-lg bg-[#286cf0] px-3 text-xs font-semibold text-white hover:bg-[#1f5ad1] cursor-pointer"
              >
                <span>Open Order 360°</span>
                <ExternalLink className="size-3.5" />
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function AuditLine({
  label,
  val,
  negative = false,
}: {
  label: string;
  val: number;
  negative?: boolean;
}) {
  return (
    <div className="flex justify-between gap-2 text-[#171717]">
      <span className="text-[#717680]">{label}</span>
      <span className={`tabular-nums font-medium ${negative ? "text-[#eb4137]" : ""}`}>
        {formatExactInr(val)}
      </span>
    </div>
  );
}


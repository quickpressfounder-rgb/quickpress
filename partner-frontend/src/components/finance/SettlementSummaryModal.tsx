import { useEffect, useState } from "react";
import { ArrowLeft, Download, FileSpreadsheet, Mail } from "lucide-react";
import { toast } from "sonner";

import {
  type SettlementBreakdown,
  downloadSettlementExcelBlob,
  downloadSettlementPdfBlob,
  emailSettlementReport,
  fetchSettlementBreakdown,
} from "@/api/partner/partner-finance-api";
import { inr } from "../../lib/currency";
import { useLanguage } from "@/lib/i18n";

interface SettlementSummaryModalProps {
  cycleId: string;
  onClose?: () => void;
}

function cleanCycleDateOnly(raw?: string): string {
  if (!raw) return "Current Cycle";
  return raw
    .replace(/^(current|weekly|daily|monthly)\s*(settlement|cycle)?\s*[•·:\-]\s*/i, "")
    .replace(/\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun),?\s+/gi, "")
    .trim();
}

/**
 * Clean double-entry Settlement Audit sub-view for a selected payout cycle.
 * Renders without a redundant back button; users navigate via the top sub-navigation tabs.
 */
export function SettlementSummaryModal({ cycleId, onClose }: SettlementSummaryModalProps) {
  const { t } = useLanguage();
  const [activeTab, setActiveTab] = useState<"summary" | "orders" | "deductions">("summary");
  const [data, setData] = useState<SettlementBreakdown | null>(null);
  const [loading, setLoading] = useState(true);
  const [emailing, setEmailing] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [downloadingExcel, setDownloadingExcel] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    fetchSettlementBreakdown(cycleId)
      .then((res) => {
        if (alive) setData(res);
      })
      .catch(() => {
        toast.error(t("Failed to load settlement details", "Failed to load settlement details"));
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [cycleId, t]);

  const handleDownloadPdf = async () => {
    setDownloadingPdf(true);
    try {
      await downloadSettlementPdfBlob(cycleId);
      toast.success(t("Settlement statement PDF downloaded", "Settlement statement PDF downloaded"));
    } catch {
      toast.error(t("Failed to download settlement PDF", "Failed to download settlement PDF"));
    } finally {
      setDownloadingPdf(false);
    }
  };

  const handleDownloadExcel = async () => {
    setDownloadingExcel(true);
    try {
      await downloadSettlementExcelBlob(cycleId);
      toast.success(t("Settlement statement Excel downloaded", "Settlement statement Excel downloaded"));
    } catch {
      toast.error(t("Failed to download settlement Excel", "Failed to download settlement Excel"));
    } finally {
      setDownloadingExcel(false);
    }
  };

  const handleEmailReport = async () => {
    setEmailing(true);
    try {
      const res = await emailSettlementReport(cycleId);
      toast.success(
        res?.message ||
          t("Statement emailed to your registered address", "Statement emailed to your registered address")
      );
    } catch {
      toast.error(t("Failed to email settlement statement", "Failed to email settlement statement"));
    } finally {
      setEmailing(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-3">
        <div className="h-20 rounded-2xl border border-zinc-200 bg-white animate-pulse" />
        <div className="h-64 rounded-2xl border border-zinc-200 bg-white animate-pulse" />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="rounded-2xl border border-zinc-200 bg-white p-8 text-center text-xs font-medium text-zinc-500">
        {t("Settlement breakdown unavailable for this cycle.", "Settlement breakdown unavailable for this cycle.")}
      </div>
    );
  }

  const rawPeriodLabel = cleanCycleDateOnly(data.cycle?.period);
  const periodLabel = data.cycle?.period ? rawPeriodLabel : t("Current Cycle", "Current Cycle");
  const utrText = data.bankDetails?.utr
    ? `${t("UTR:", "UTR:")} ${data.bankDetails.utr}`
    : t("Pending Payout", "Pending Payout");

  return (
    <div className="space-y-4">
      {/* Cycle Audit Header Card */}
      <div className="rounded-2xl border border-zinc-200 bg-white p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          {onClose ? (
            <button
              type="button"
              onClick={onClose}
              aria-label={t("Back to passbook", "Back to passbook")}
              className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-xl border border-zinc-200 bg-zinc-50 text-zinc-800 hover:bg-zinc-100 cursor-pointer"
            >
              <ArrowLeft className="size-4" />
            </button>
          ) : null}
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold text-zinc-950 tabular-nums">
              {periodLabel}
            </h2>
            <p className="mt-0.5 text-[11px] font-medium text-zinc-500 tabular-nums break-words">
              {utrText} · {data.totalOrders} {t("orders", "orders")} ·{" "}
              {data.bankDetails?.bankName || t("Bank", "Bank")}{" "}
              {data.bankDetails?.accountNumberMasked || ""}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={emailing}
            onClick={handleEmailReport}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white hover:bg-zinc-50 px-3 py-2 text-xs font-semibold text-zinc-800 cursor-pointer disabled:opacity-50"
          >
            <Mail className="size-3.5" />
            {emailing ? t("Sending...", "Sending...") : t("Email Report", "Email Report")}
          </button>
          <button
            type="button"
            disabled={downloadingExcel}
            onClick={handleDownloadExcel}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white hover:bg-zinc-50 px-3 py-2 text-xs font-semibold text-zinc-800 cursor-pointer disabled:opacity-50"
          >
            <FileSpreadsheet className="size-3.5" />
            {downloadingExcel ? t("Preparing...", "Preparing...") : t("Excel", "Excel")}
          </button>
          <button
            type="button"
            disabled={downloadingPdf}
            onClick={handleDownloadPdf}
            className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 px-3.5 py-2 text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
          >
            <Download className="size-3.5" />
            {downloadingPdf ? t("Preparing...", "Preparing...") : t("Download PDF", "Download PDF")}
          </button>
        </div>
      </div>

      {/* Sub-Tabs */}
      <div className="inline-flex rounded-xl border border-zinc-200 bg-zinc-100/80 p-1 gap-1">
        {[
          { id: "summary", label: t("A–F Double-Entry Summary", "A–F Double-Entry Summary") },
          {
            id: "orders",
            label: `${t("Orders Audit", "Orders Audit")} (${data.orders?.length || data.totalOrders || 0})`,
          },
          { id: "deductions", label: t("Taxes & Deductions", "Taxes & Deductions") },
        ].map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id as any)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                active ? "bg-white text-zinc-950 shadow-2xs" : "text-zinc-600 hover:text-zinc-950"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Panel 1: A-F Summary */}
      {activeTab === "summary" ? (
        <div className="space-y-3">
          <section className="rounded-2xl border border-zinc-200 bg-white overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 bg-zinc-50/80 border-b border-zinc-100 text-xs font-bold text-zinc-950">
              <span>{t("A. Net Order Value", "A. Net Order Value")}</span>
              <span className="tabular-nums">+{inr(data.netOrderValueA?.total)}</span>
            </div>
            <div className="divide-y divide-zinc-100 text-xs">
              <div className="flex justify-between px-4 py-2.5 text-zinc-600">
                <span>{t("Garment Care Subtotals", "Garment Care Subtotals")}</span>
                <span className="font-semibold text-zinc-900 tabular-nums">
                  {inr(data.netOrderValueA?.itemSubtotal)}
                </span>
              </div>
              <div className="flex justify-between px-4 py-2.5 text-zinc-600">
                <span>{t("Customer Taxes Collected", "Customer Taxes Collected")}</span>
                <span className="font-semibold text-zinc-900 tabular-nums">
                  {inr(data.netOrderValueA?.totalGstCollected)}
                </span>
              </div>
              {(data.netOrderValueA?.ownFleetDeliveryPayout || 0) > 0 ? (
                <div className="flex justify-between px-4 py-2.5 text-zinc-600">
                  <span>{t("Own-Fleet Delivery Fee Pass-Through", "Own-Fleet Delivery Fee Pass-Through")}</span>
                  <span className="font-semibold text-emerald-700 tabular-nums">
                    +{inr(data.netOrderValueA?.ownFleetDeliveryPayout || 0)}
                  </span>
                </div>
              ) : null}
              {(data.netOrderValueA?.restaurantDiscountPromos || 0) +
                (data.netOrderValueA?.restaurantDiscountFlat || 0) >
              0 ? (
                <div className="flex justify-between px-4 py-2.5 text-zinc-600">
                  <span>{t("Store Promotional Discounts", "Store Promotional Discounts")}</span>
                  <span className="font-semibold text-rose-600 tabular-nums">
                    -
                    {inr(
                      (data.netOrderValueA?.restaurantDiscountPromos || 0) +
                        (data.netOrderValueA?.restaurantDiscountFlat || 0)
                    )}
                  </span>
                </div>
              ) : null}
            </div>
          </section>

          <section className="rounded-2xl border border-zinc-200 bg-white overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 bg-zinc-50/80 border-b border-zinc-100 text-xs font-bold text-zinc-950">
              <span>{t("B. Additions & Express Incentives", "B. Additions & Express Incentives")}</span>
              <span className="text-emerald-700 tabular-nums">+{inr(data.additionsB?.total)}</span>
            </div>
            <div className="divide-y divide-zinc-100 text-xs">
              <div className="flex justify-between px-4 py-2.5 text-zinc-600">
                <span>{t("Incentive & Express Bonus", "Incentive & Express Bonus")}</span>
                <span className="font-semibold text-emerald-700 tabular-nums">
                  +{inr(data.additionsB?.targetIncentiveBonus || 0)}
                </span>
              </div>
              {(data.additionsB?.qualityRatingBonus || 0) > 0 && (
                <div className="flex justify-between px-4 py-2.5 text-zinc-600">
                  <span>{t("Zomato Rating Quality Bonus (Super Partner)", "Zomato Rating Quality Bonus (Super Partner)")}</span>
                  <span className="font-semibold text-emerald-700 tabular-nums">
                    +{inr(data.additionsB?.qualityRatingBonus || 0)}
                  </span>
                </div>
              )}
              <div className="flex justify-between px-4 py-2.5 text-zinc-600">
                <span>{t("TDS Credits (194H / 194C)", "TDS Credits (194H / 194C)")}</span>
                <span className="font-semibold text-zinc-900 tabular-nums">
                  +{inr((data.additionsB?.tds194h || 0) + (data.additionsB?.tds194c || 0))}
                </span>
              </div>
            </div>
          </section>

          <section className="rounded-2xl border border-zinc-200 bg-white overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 bg-zinc-50/80 border-b border-zinc-100 text-xs font-bold text-zinc-950">
              <span>{t("C & D. Commission & Statutory Taxes", "C & D. Commission & Statutory Taxes")}</span>
              <span className="text-rose-600 tabular-nums">
                -{inr((data.orderLevelDeductionsC?.total || 0) + (data.taxDeductionsD?.total || 0))}
              </span>
            </div>
            <div className="divide-y divide-zinc-100 text-xs">
              <div className="flex justify-between px-4 py-2.5 text-zinc-600">
                <span>
                  {t("Platform Service Commission", "Platform Service Commission")} (
                  {data.orderLevelDeductionsC?.commissionRatePct || 15}%)
                </span>
                <span className="font-semibold text-rose-600 tabular-nums">
                  -{inr(data.orderLevelDeductionsC?.platformCommission)}
                </span>
              </div>
              <div className="flex justify-between px-4 py-2.5 text-zinc-600">
                <span>{t("GST on Service Fees (18%)", "GST on Service Fees (18%)")}</span>
                <span className="font-semibold text-rose-600 tabular-nums">
                  -{inr(data.taxDeductionsD?.gstOnServiceFees18)}
                </span>
              </div>
              <div className="flex justify-between px-4 py-2.5 text-zinc-600">
                <span>{t("Statutory TDS 194O & TCS GST", "Statutory TDS 194O & TCS GST")}</span>
                <span className="font-semibold text-rose-600 tabular-nums">
                  -{inr((data.taxDeductionsD?.tds194o || 0) + (data.taxDeductionsD?.tcsGst || 0))}
                </span>
              </div>
              {(data.orderLevelDeductionsC?.codCashWithPartner || 0) > 0 ? (
                <div className="flex justify-between px-4 py-2.5 text-zinc-600">
                  <span>{t("COD Cash Collected by Store Rider", "COD Cash Collected by Store Rider")}</span>
                  <span className="font-semibold text-rose-600 tabular-nums">
                    -{inr(data.orderLevelDeductionsC?.codCashWithPartner || 0)}
                  </span>
                </div>
              ) : null}
            </div>
          </section>

          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 sm:p-5 flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-bold text-emerald-950">
                {t("Final Net Bank Credit", "Final Net Bank Credit")}
              </p>
              <p className="text-[11px] font-medium text-emerald-800 mt-0.5 tabular-nums">
                {data.bankDetails?.transferMode || t("IMPS / NEFT", "IMPS / NEFT")} ·{" "}
                {data.bankDetails?.accountNumberMasked || ""}
              </p>
            </div>
            <span className="text-xl sm:text-2xl font-bold text-emerald-900 tabular-nums">
              {inr(data.estNetPayout)}
            </span>
          </div>
        </div>
      ) : null}

      {/* Panel 2: Orders Audit (Single-screen responsive rows — zero horizontal scroll) */}
      {activeTab === "orders" ? (
        <div className="rounded-2xl border border-zinc-200 bg-white overflow-hidden divide-y divide-zinc-100 text-xs">
          {(data.orders || []).length === 0 ? (
            <div className="py-8 text-center text-zinc-500">
              {t("No orders recorded in this settlement cycle.", "No orders recorded in this settlement cycle.")}
            </div>
          ) : (
            data.orders.map((ord) => {
              const deductions =
                (ord.commission || 0) + (ord.gstOnCommission || 0) + (ord.tcsGst || 0);
              return (
                <div key={ord.orderId} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-zinc-50/70">
                  <div className="min-w-0 flex-1">
                    <div className="font-bold text-zinc-950 tabular-nums">#{ord.orderCode}</div>
                    <div className="mt-0.5 text-[11px] text-zinc-500 tabular-nums">
                      {ord.date} · Gross {inr(ord.grossValue)} · Fee -{inr(deductions)}
                    </div>
                  </div>
                  <div className="shrink-0 text-right font-bold text-emerald-700 tabular-nums">
                    {inr(ord.netEarning)}
                  </div>
                </div>
              );
            })
          )}
        </div>
      ) : null}

      {/* Panel 3: Statutory Deductions & Growth Adjustments */}
      {activeTab === "deductions" ? (
        <div className="rounded-2xl border border-zinc-200 bg-white p-4 sm:p-5 space-y-3 text-xs">
          <h3 className="font-bold text-zinc-950">
            {t("Statutory Taxes & Operational Charges", "Statutory Taxes & Operational Charges")}
          </h3>
          <div className="divide-y divide-zinc-100">
            <div className="flex justify-between py-2.5">
              <span className="text-zinc-600">{t("Platform Commission", "Platform Commission")}</span>
              <span className="font-semibold text-rose-600 tabular-nums">
                -{inr(data.orderLevelDeductionsC?.platformCommission)}
              </span>
            </div>
            <div className="flex justify-between py-2.5">
              <span className="text-zinc-600">
                {t(
                  "18% GST on Platform Fee (Eligible for ITC)",
                  "18% GST on Platform Fee (Eligible for ITC)"
                )}
              </span>
              <span className="font-semibold text-rose-600 tabular-nums">
                -{inr(data.taxDeductionsD?.gstOnServiceFees18)}
              </span>
            </div>
            <div className="flex justify-between py-2.5">
              <span className="text-zinc-600">{t("TDS 194O + TCS GST", "TDS 194O + TCS GST")}</span>
              <span className="font-semibold text-rose-600 tabular-nums">
                -{inr((data.taxDeductionsD?.tds194o || 0) + (data.taxDeductionsD?.tcsGst || 0))}
              </span>
            </div>
            {(data.investmentsInGrowthE?.total || 0) + (data.suppliesSpendF?.total || 0) > 0 ? (
              <div className="flex justify-between py-2.5">
                <span className="text-zinc-600">
                  {t("Ads, Promos & Packaging Supplies", "Ads, Promos & Packaging Supplies")}
                </span>
                <span className="font-semibold text-rose-600 tabular-nums">
                  -{inr((data.investmentsInGrowthE?.total || 0) + (data.suppliesSpendF?.total || 0))}
                </span>
              </div>
            ) : null}
            {(data.expenses || []).map((exp, idx) => (
              <div key={idx} className="flex justify-between py-2.5">
                <span className="text-zinc-600">
                  {exp.title} ({exp.date})
                </span>
                <span className="font-semibold text-zinc-900 tabular-nums">{inr(exp.amount)}</span>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

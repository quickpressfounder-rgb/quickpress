import { useEffect, useMemo, useState } from "react";
import { Download, Eye, Search, X } from "lucide-react";
import { toast } from "sonner";

import { Toaster } from "@/shared/ui/sonner";
import { PartnerLayout } from "../components/layout/PartnerLayout";
import { PartnerCardsSkeleton } from "../components/PartnerSkeletons";
import { usePartnerResource } from "../hooks/use-partner-resource";
import { fetchPartnerProfile } from "@/api/partner/partner-profile-api";
import { fetchBankDetails, type PartnerBankAccount } from "@/api/partner/partner-operations-api";
import {
  fetchPartnerCommissionTier,
  type PartnerCommissionTier,
} from "@/api/partner/partner-commission-api";
import {
  type FinanceOverviewResponse,
  type PassbookEntry,
  type SettlementOrder,
  type TaxInvoice,
  downloadCommissionInvoiceExcelBlob,
  downloadCommissionInvoicePdfBlob,
  downloadPartnerInvoicePdfBlob,
  downloadSettlementExcelBlob,
  downloadSettlementPdfBlob,
  fetchFinanceOverview,
  fetchFinanceTaxInvoices,
  getCachedFinanceInvoices,
  getCachedFinanceOverview,
} from "@/api/partner/partner-finance-api";
import { SettlementSummaryModal } from "../components/finance/SettlementSummaryModal";
import { inr } from "../lib/currency";
import { useLanguage } from "../lib/i18n";

/** Format cycle/payout dates cleanly as Date & Month only (strips prefixes & weekday names). */
function formatDateMonthOnly(raw?: string | null): string {
  if (!raw) return "—";
  return raw
    .replace(/^(current|weekly|daily|monthly)\s*(settlement|cycle)?\s*[•·:\-]\s*/i, "")
    .replace(/\b(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|Mon|Tue|Wed|Thu|Fri|Sat|Sun),?\s+/gi, "")
    .trim();
}

export function EarningsScreen() {
  const { t } = useLanguage();
  const { data: profile } = usePartnerResource(fetchPartnerProfile);

  const cachedOverview = getCachedFinanceOverview();
  const cachedInvoices = getCachedFinanceInvoices();

  const [financeData, setFinanceData] = useState<FinanceOverviewResponse | null>(cachedOverview);
  const [registeredBank, setRegisteredBank] = useState<PartnerBankAccount | null>(null);
  const [commissionTier, setCommissionTier] = useState<PartnerCommissionTier | null>(null);
  const [invoices, setInvoices] = useState<TaxInvoice[]>(cachedInvoices?.invoices || []);
  const [orderInvoices, setOrderInvoices] = useState<TaxInvoice[]>(
    cachedInvoices?.orderInvoices || []
  );
  const [loading, setLoading] = useState(!cachedOverview);

  const [activeSubTab, setActiveSubTab] = useState<"passbook" | "trends" | "invoices">("passbook");
  const [passbookViewMode, setPassbookViewMode] = useState<"cycles" | "orders">("cycles");
  const [statusFilter, setStatusFilter] = useState<"all" | "settled" | "processing">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCycleForAudit, setSelectedCycleForAudit] = useState<string | null>(null);
  const [selectedOrderForView, setSelectedOrderForView] = useState<SettlementOrder | null>(null);
  const [selectedInvoiceForView, setSelectedInvoiceForView] = useState<TaxInvoice | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [hoveredDayIdx, setHoveredDayIdx] = useState<number | null>(null);

  useEffect(() => {
    let alive = true;
    const loadData = async () => {
      try {
        const [overview, invRes, tierRes, bankRes] = await Promise.all([
          fetchFinanceOverview().catch(() => null),
          fetchFinanceTaxInvoices().catch(() => ({ invoices: [], orderInvoices: [] })),
          fetchPartnerCommissionTier().catch(() => null),
          fetchBankDetails().catch(() => null),
        ]);
        if (!alive) return;
        if (overview) setFinanceData(overview);
        if (bankRes) setRegisteredBank(bankRes);
        if (tierRes) setCommissionTier(tierRes);
        if (invRes?.invoices) setInvoices(invRes.invoices);
        if (invRes?.orderInvoices) {
          setOrderInvoices(
            invRes.orderInvoices.filter((inv) => Boolean(inv && inv.amount > 0))
          );
        }
      } finally {
        if (alive) setLoading(false);
      }
    };
    void loadData();
    return () => {
      alive = false;
    };
  }, []);

  const copyToClipboard = (text: string, label = "UTR") => {
    if (!text) return;
    void navigator.clipboard?.writeText(text);
    toast.success(`${label} ${t("copied", "copied")}`);
  };

  const handleDownloadCyclePdf = async (cycleId: string) => {
    setDownloadingId(`pdf-${cycleId}`);
    try {
      await downloadSettlementPdfBlob(cycleId);
      toast.success(t("Settlement PDF downloaded", "Settlement PDF downloaded"));
    } catch (err: any) {
      toast.error(err?.message || "Failed to download PDF");
    } finally {
      setDownloadingId(null);
    }
  };

  const handleDownloadCycleExcel = async (cycleId: string) => {
    setDownloadingId(`csv-${cycleId}`);
    try {
      await downloadSettlementExcelBlob(cycleId);
      toast.success("Settlement CSV downloaded");
    } catch (err: any) {
      toast.error(err?.message || "Failed to download CSV");
    } finally {
      setDownloadingId(null);
    }
  };

  const handleDownloadOrderInvoicePdf = async (inv: TaxInvoice) => {
    const targetId = inv.orderNumber || inv.invoiceNumber;
    setDownloadingId(inv.invoiceNumber);
    try {
      await downloadPartnerInvoicePdfBlob(
        targetId,
        `QuickPress-Invoice-${inv.invoiceNumber.replace(/\//g, "-")}.pdf`
      );
      toast.success(`${t("Invoice", "Invoice")} ${inv.invoiceNumber} ${t("downloaded", "downloaded")}`);
    } catch (err: any) {
      toast.error(err?.message || t("Failed to download order invoice", "Failed to download order invoice"));
    } finally {
      setDownloadingId(null);
    }
  };

  const handleDownloadCommissionPdf = async (inv: TaxInvoice) => {
    const urlParts = inv.downloadUrl ? inv.downloadUrl.split("/") : [];
    const periodKey = urlParts[urlParts.length - 2] || "current";
    setDownloadingId(`comm-pdf-${inv.invoiceNumber}`);
    try {
      await downloadCommissionInvoicePdfBlob(
        periodKey,
        `QuickPress-Commission-${inv.invoiceNumber}.pdf`
      );
      toast.success(`${t("Commission invoice", "Commission invoice")} ${inv.invoiceNumber} ${t("downloaded", "downloaded")}`);
    } catch (err: any) {
      toast.error(err?.message || t("Failed to download commission PDF", "Failed to download commission PDF"));
    } finally {
      setDownloadingId(null);
    }
  };

  const handleDownloadCommissionExcel = async (inv: TaxInvoice) => {
    const urlParts = inv.downloadUrl ? inv.downloadUrl.split("/") : [];
    const periodKey = urlParts[urlParts.length - 2] || "current";
    setDownloadingId(`comm-xls-${inv.invoiceNumber}`);
    try {
      await downloadCommissionInvoiceExcelBlob(
        periodKey,
        `QuickPress-Commission-${inv.invoiceNumber}.xlsx`
      );
      toast.success(`${t("Commission Excel", "Commission Excel")} ${inv.invoiceNumber} ${t("downloaded", "downloaded")}`);
    } catch (err: any) {
      toast.error(err?.message || t("Failed to download commission Excel", "Failed to download commission Excel"));
    } finally {
      setDownloadingId(null);
    }
  };

  const currentCycle = financeData?.currentCycle;
  const pastCycles = financeData?.pastCycles || [];

  const profileAcctDigits = (profile?.accountNumber || "").replace(/\D/g, "");
  const profileMaskedAcct =
    profileAcctDigits.length >= 4
      ? `•••• •••• ${profileAcctDigits.slice(-4)}`
      : profile?.accountNumber || "";

  const bankDetails = useMemo(() => {
    const apiBank = financeData?.bankDetails;
    const cleanBankName = (val?: string | null) => {
      const s = (val || "").trim();
      if (!s) return "";
      const low = s.toLowerCase();
      if (low === "bank not linked" || low === "bank account not linked") return "";
      return s;
    };
    const cleanMasked = (val?: string | null) => {
      const s = (val || "").trim();
      if (!s || s === "—" || s.toLowerCase() === "not linked") return "";
      return s;
    };

    const realAccountRaw =
      (registeredBank?.accountNumber || "").trim() ||
      (profile?.accountNumber || "").trim() ||
      (apiBank?.accountNumber || "").trim();
    const realBankName =
      cleanBankName(registeredBank?.bankName) ||
      cleanBankName(profile?.bankName) ||
      cleanBankName(apiBank?.bankName);
    const realIfsc =
      (registeredBank?.ifscCode || "").trim().toUpperCase() ||
      (profile?.ifsc || "").trim().toUpperCase() ||
      (apiBank?.ifsc || "").trim().toUpperCase();
    const realHolder =
      (registeredBank?.accountHolderName || "").trim() ||
      (profile?.accountHolder || "").trim() ||
      (apiBank?.accountHolder && apiBank.accountHolder !== "Store Partner" && apiBank.accountHolder !== "Merchant Partner"
        ? apiBank.accountHolder.trim()
        : "") ||
      (profile?.ownerName || "").trim() ||
      (profile?.businessName || "").trim();
    const realUpi = (registeredBank?.upiId || apiBank?.upiId || "").trim();

    const acctDisplay = realAccountRaw || cleanMasked(apiBank?.accountNumberMasked) || "";
    const hasLinkedAccount = Boolean(realAccountRaw || cleanMasked(apiBank?.accountNumberMasked) || realUpi);
    const verified = Boolean(
      registeredBank?.isVerified ||
        apiBank?.isVerified ||
        (hasLinkedAccount && (realIfsc.length >= 8 || profile?.isVerified))
    );

    return {
      accountHolder: realHolder || profile?.businessName || "Registered Store",
      bankName: realBankName || (realUpi ? "UPI Linked" : "Bank Not Linked"),
      accountNumberDisplay: acctDisplay || "—",
      accountNumberMasked: acctDisplay || "—",
      ifsc: realIfsc,
      upiId: realUpi,
      isLinked: hasLinkedAccount,
      isVerified: verified,
      utr: apiBank?.utr || null,
      creditedAt: apiBank?.creditedAt || null,
      transferMode:
        apiBank?.transferMode && !apiBank.transferMode.toLowerCase().includes("link bank")
          ? apiBank.transferMode
          : hasLinkedAccount
            ? "IMPS / NEFT Auto"
            : "Registration Bank Pending",
    };
  }, [financeData?.bankDetails, registeredBank, profile]);

  const passbookCycles: PassbookEntry[] = useMemo(() => {
    if (financeData?.passbook && financeData.passbook.length > 0) {
      return financeData.passbook;
    }
    const list: PassbookEntry[] = pastCycles.map((c) => ({
      id: c.cycleId,
      type: "cycle_settlement" as const,
      title: c.period,
      period: c.period,
      date: c.payoutDate,
      utr: c.utr || null,
      status: c.status === "PAID" ? "SETTLED" : c.status,
      orderCount: c.orderCount,
      grossAmount: c.grossAmount || 0,
      commissionAmount: c.commissionAmount || 0,
      tcsAmount: c.tcsAmount || 0,
      taxTotal: c.taxTotal || 0,
      netCredit: c.netPayout,
      bankName: c.bankName || bankDetails.bankName,
      accountNumberMasked: c.accountNumberMasked || bankDetails.accountNumberMasked,
      cycleId: c.cycleId,
    }));
    if (currentCycle) {
      list.unshift({
        id: "current",
        type: "current_cycle" as const,
        title: currentCycle.period,
        period: currentCycle.period,
        date: currentCycle.payoutDate,
        utr: null,
        status: "ACCRUING",
        orderCount: currentCycle.orderCount,
        grossAmount: currentCycle.grossAmount || 0,
        commissionAmount: currentCycle.commissionAmount || 0,
        tcsAmount: currentCycle.tcsAmount || 0,
        taxTotal:
          currentCycle.taxTotal ??
          (currentCycle.commissionAmount || 0) * 0.18 + (currentCycle.tcsAmount || 0),
        netCredit: currentCycle.estPayout,
        bankName: bankDetails.bankName,
        accountNumberMasked: bankDetails.accountNumberMasked,
        cycleId: currentCycle.cycleId || "current",
      });
    }
    return list;
  }, [financeData?.passbook, pastCycles, currentCycle, bankDetails]);

  const allOrders: SettlementOrder[] = useMemo(
    () =>
      financeData?.allSettledOrders?.length
        ? financeData.allSettledOrders
        : financeData?.currentOrders || [],
    [financeData]
  );

  const filteredCycles = useMemo(
    () =>
      passbookCycles.filter((c) => {
        const normStatus = (c.status || "").toUpperCase();
        if (statusFilter === "settled" && normStatus !== "SETTLED" && normStatus !== "PAID") {
          return false;
        }
        if (
          statusFilter === "processing" &&
          normStatus !== "ACCRUING" &&
          normStatus !== "PROCESSING" &&
          normStatus !== "PENDING" &&
          normStatus !== "UNPAID"
        ) {
          return false;
        }
        if (searchQuery.trim()) {
          const q = searchQuery.toLowerCase().trim();
          return (
            c.period.toLowerCase().includes(q) ||
            (c.utr ? c.utr.toLowerCase().includes(q) : false) ||
            c.date.toLowerCase().includes(q)
          );
        }
        return true;
      }),
    [passbookCycles, statusFilter, searchQuery]
  );

  const filteredOrders = useMemo(
    () =>
      allOrders.filter((ord) => {
        const settled =
          ord.isSettled || ord.settlementStatus === "PAID" || ord.settlementStatus === "SETTLED";
        if (statusFilter === "settled" && !settled) return false;
        if (statusFilter === "processing" && settled) return false;
        if (searchQuery.trim()) {
          const q = searchQuery.toLowerCase().trim();
          return (
            ord.orderCode.toLowerCase().includes(q) ||
            (ord.utr ? ord.utr.toLowerCase().includes(q) : false) ||
            (ord.cyclePeriod ? ord.cyclePeriod.toLowerCase().includes(q) : false)
          );
        }
        return true;
      }),
    [allOrders, statusFilter, searchQuery]
  );

  const filteredOrderInvoices = useMemo(
    () =>
      orderInvoices.filter((inv) => {
        if (!searchQuery.trim()) return true;
        const q = searchQuery.toLowerCase().trim();
        return (
          inv.invoiceNumber.toLowerCase().includes(q) ||
          (inv.orderNumber ? inv.orderNumber.toLowerCase().includes(q) : false)
        );
      }),
    [orderInvoices, searchQuery]
  );

  const totalSettledLifetime = useMemo(() => {
    if (typeof financeData?.settledLifetime === "number") {
      return financeData.settledLifetime;
    }
    return passbookCycles
      .filter((c) => c.status === "SETTLED" || c.status === "PAID")
      .reduce((sum, c) => sum + (c.netCredit || 0), 0);
  }, [financeData?.settledLifetime, passbookCycles]);

  const latestSettledCycle = useMemo(
    () =>
      passbookCycles.find((c) => (c.status === "SETTLED" || c.status === "PAID") && c.utr) ||
      null,
    [passbookCycles]
  );

  const currentAccruingBalance = currentCycle?.estPayout || 0;

  // Daily trend chart geometry
  const dailyTrend = financeData?.dailyTrend || [];
  const chartPoints = useMemo(() => {
    if (dailyTrend.length === 0) return [];
    const maxVal = Math.max(...dailyTrend.map((d) => Math.max(d.netPayout, 1)), 500);
    const width = 620;
    const height = 165;
    const padX = 20;
    const padTop = 18;
    const padBottom = 22;
    const usableW = width - padX * 2;
    const usableH = height - padTop - padBottom;

    return dailyTrend.map((d, i) => {
      const x = padX + (i / Math.max(1, dailyTrend.length - 1)) * usableW;
      const y = padTop + (1 - d.netPayout / maxVal) * usableH;
      return { x, y, item: d };
    });
  }, [dailyTrend]);

  const { linePath, areaPath } = useMemo(() => {
    const first = chartPoints[0];
    const last = chartPoints[chartPoints.length - 1];
    if (!first || !last || chartPoints.length < 2) return { linePath: "", areaPath: "" };
    let d = `M ${first.x} ${first.y}`;
    for (let i = 0; i < chartPoints.length - 1; i++) {
      const p0 = chartPoints[i]!;
      const p1 = chartPoints[i + 1]!;
      const mx = (p0.x + p1.x) / 2;
      d += ` C ${mx} ${p0.y}, ${mx} ${p1.y}, ${p1.x} ${p1.y}`;
    }
    const baseY = 165 - 22;
    return {
      linePath: d,
      areaPath: `${d} L ${last.x} ${baseY} L ${first.x} ${baseY} Z`,
    };
  }, [chartPoints]);

  const marginSplit = financeData?.realizedMarginSplit;
  const commissionPct = marginSplit ? marginSplit.commissionPct : financeData?.commissionRatePct || 15;
  const tcsPct = marginSplit ? marginSplit.taxPct : 1;
  const takeHomePct = marginSplit
    ? marginSplit.netPct
    : Math.max(0, 100 - commissionPct - tcsPct);

  const realizedGrossTotal = useMemo(() => {
    if (typeof marginSplit?.grossTotal === "number" && marginSplit.grossTotal > 0) {
      return marginSplit.grossTotal;
    }
    return passbookCycles.reduce((sum, c) => sum + (c.grossAmount || 0), 0);
  }, [marginSplit?.grossTotal, passbookCycles]);

  const realizedCommissionTotal = useMemo(() => {
    if (typeof marginSplit?.commissionTotal === "number" && marginSplit.commissionTotal > 0) {
      return marginSplit.commissionTotal;
    }
    return passbookCycles.reduce((sum, c) => sum + (c.commissionAmount || 0), 0);
  }, [marginSplit?.commissionTotal, passbookCycles]);

  const realizedTaxTotal = useMemo(() => {
    if (typeof marginSplit?.taxTotal === "number" && marginSplit.taxTotal > 0) {
      return marginSplit.taxTotal;
    }
    return passbookCycles.reduce((sum, c) => sum + (c.taxTotal || 0), 0);
  }, [marginSplit?.taxTotal, passbookCycles]);

  const realizedNetTotal = useMemo(() => {
    if (typeof marginSplit?.netTotal === "number" && marginSplit.netTotal > 0) {
      return marginSplit.netTotal;
    }
    return passbookCycles.reduce((sum, c) => sum + (c.netCredit || 0), 0);
  }, [marginSplit?.netTotal, passbookCycles]);

  return (
    <PartnerLayout activeTab="earnings" title={t("Settlements & Payouts", "Settlements & Payouts")}>
      <div className="min-h-full bg-[#FAFAFA] pb-20 text-zinc-950">
        {/* Ultra-Clean Sticky Header (ONLY "Settlements & Payouts" — nothing else) */}
        <header className="sticky top-0 md:top-14 z-30 border-b border-zinc-200/80 bg-white/95 backdrop-blur-md">
          <div className="app-header-safe mx-auto max-w-6xl px-4 pb-3.5 md:px-6 md:pt-4">
            <h1 className="text-base sm:text-lg font-bold tracking-tight text-zinc-950">
              {t("Settlements & Payouts", "Settlements & Payouts")}
            </h1>
          </div>
        </header>

        {/* Sub-Navigation Bar */}
        <nav className="border-b border-zinc-200 bg-white">
          <div className="mx-auto flex max-w-6xl items-center gap-6 overflow-x-auto no-scrollbar px-4 md:px-6">
            <button
              type="button"
              onClick={() => {
                setSelectedCycleForAudit(null);
                setActiveSubTab("passbook");
              }}
              className={`shrink-0 inline-flex items-center gap-1.5 border-b-2 py-3 text-xs font-semibold transition-colors cursor-pointer ${
                activeSubTab === "passbook" && !selectedCycleForAudit
                  ? "border-zinc-950 text-zinc-950 font-bold"
                  : "border-transparent text-zinc-500 hover:text-zinc-900"
              }`}
            >
              <span>{t("Settlement Passbook", "Settlement Passbook")}</span>
              {passbookCycles.length > 0 ? (
                <span className="rounded-full bg-zinc-100 px-1.5 py-0.5 text-[10px] font-bold text-zinc-700 tabular-nums">
                  {passbookCycles.length}
                </span>
              ) : null}
            </button>

            <button
              type="button"
              onClick={() => {
                setSelectedCycleForAudit(null);
                setActiveSubTab("trends");
              }}
              className={`shrink-0 border-b-2 py-3 text-xs font-semibold transition-colors cursor-pointer ${
                activeSubTab === "trends" && !selectedCycleForAudit
                  ? "border-zinc-950 text-zinc-950 font-bold"
                  : "border-transparent text-zinc-500 hover:text-zinc-900"
              }`}
            >
              {t("Cashflow & Margin", "Cashflow & Margin")}
            </button>

            <button
              type="button"
              onClick={() => {
                setSelectedCycleForAudit(null);
                setActiveSubTab("invoices");
              }}
              className={`shrink-0 inline-flex items-center gap-1.5 border-b-2 py-3 text-xs font-semibold transition-colors cursor-pointer ${
                activeSubTab === "invoices" && !selectedCycleForAudit
                  ? "border-zinc-950 text-zinc-950 font-bold"
                  : "border-transparent text-zinc-500 hover:text-zinc-900"
              }`}
            >
              <span>{t("GST & Tax Invoices", "GST & Tax Invoices")}</span>
              {invoices.length + orderInvoices.length > 0 ? (
                <span className="rounded-full bg-zinc-100 px-1.5 py-0.5 text-[10px] font-bold text-zinc-700 tabular-nums">
                  {invoices.length + orderInvoices.length}
                </span>
              ) : null}
            </button>
          </div>
        </nav>

        {/* Main Content Workspace */}
        <div className="mx-auto max-w-6xl px-4 pt-4 md:px-6 space-y-5">
          {loading ? (
            <PartnerCardsSkeleton />
          ) : selectedCycleForAudit ? (
            <SettlementSummaryModal
              cycleId={selectedCycleForAudit}
              onClose={() => setSelectedCycleForAudit(null)}
            />
          ) : (
            <>
              {/* Hero Settlement Rail (Automated Bank Settlement — Clean Single Metric) */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                {/* Left: Next Scheduled Bank Settlement */}
                <section className="lg:col-span-6 rounded-2xl border border-zinc-200 bg-white p-5 flex flex-col justify-between gap-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                        Next Automated Bank Settlement
                      </p>
                      <p className="mt-1.5 text-3xl font-bold tracking-tight text-zinc-950 tabular-nums">
                        {inr(currentAccruingBalance)}
                      </p>
                    </div>
                    {currentCycle?.payoutDate ? (
                      <span className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-[11px] font-bold text-amber-800 tabular-nums">
                        Scheduled {formatDateMonthOnly(currentCycle.payoutDate)}
                      </span>
                    ) : null}
                  </div>
                  <div className="flex items-center justify-between pt-3 border-t border-zinc-100 text-xs text-zinc-500">
                    <span className="tabular-nums">
                      {currentCycle?.orderCount ?? 0} {t("orders in current cycle", "orders in current cycle")}
                    </span>
                    <button
                      type="button"
                      onClick={() => setSelectedCycleForAudit(currentCycle?.cycleId || "current")}
                      className="inline-flex items-center gap-1 font-bold text-zinc-900 hover:underline cursor-pointer"
                    >
                      <Eye className="size-3.5" />
                      View breakdown
                    </button>
                  </div>
                </section>

                {/* Right: Registered Bank Destination & Latest UTR */}
                <section className="lg:col-span-6 rounded-2xl border border-zinc-200 bg-white p-5 flex flex-col justify-between gap-4">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                        Payout Destination Rail
                      </span>
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${
                          bankDetails.isVerified
                            ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                            : bankDetails.isLinked
                              ? "border-amber-200 bg-amber-50 text-amber-800"
                              : "border-rose-200 bg-rose-50 text-rose-700"
                        }`}
                      >
                        {bankDetails.isVerified
                          ? "Verified"
                          : bankDetails.isLinked
                            ? "Registered"
                            : "Not Linked"}
                      </span>
                    </div>
                    <p className="mt-2.5 text-sm font-bold text-zinc-950 tabular-nums">
                      {bankDetails.bankName} · {bankDetails.accountNumberDisplay}
                    </p>
                    <p className="mt-0.5 text-[11px] font-medium text-zinc-500 tabular-nums">
                      {bankDetails.accountHolder ? `${bankDetails.accountHolder} · ` : ""}
                      {bankDetails.ifsc ? `IFSC ${bankDetails.ifsc} · ` : ""}
                      {bankDetails.upiId ? `UPI ${bankDetails.upiId} · ` : ""}
                      {bankDetails.transferMode}
                    </p>
                  </div>

                  <div className="rounded-xl border border-dashed border-zinc-300 bg-zinc-50/70 px-3.5 py-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">
                        Last Settled UTR
                      </p>
                      <p className="text-xs font-bold text-zinc-950 truncate tabular-nums">
                        {latestSettledCycle?.utr || bankDetails.utr || "Awaiting first bank run"}
                      </p>
                    </div>
                    {latestSettledCycle?.utr || bankDetails.utr ? (
                      <button
                        type="button"
                        onClick={() =>
                          copyToClipboard(
                            String(latestSettledCycle?.utr || bankDetails.utr),
                            "UTR"
                          )
                        }
                        className="shrink-0 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-100 px-2.5 py-1 text-[11px] font-semibold text-zinc-800 cursor-pointer"
                      >
                        Copy
                      </button>
                    ) : null}
                  </div>
                </section>
              </div>

              {/* Zomato Rating Tier & Commission Benefit Banner */}
              {commissionTier && (
                <section
                  className={`rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                    commissionTier.lowRatingAlert
                      ? "border-rose-200 bg-rose-50/70"
                      : (commissionTier.ratingModifierPct ?? 0) < 0
                      ? "border-emerald-200 bg-emerald-50/70"
                      : "border-zinc-200 bg-white"
                  }`}
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-extrabold uppercase tracking-wider text-zinc-900">
                        {commissionTier.ratingTier || t("Standard Partner", "Standard Partner")}
                      </span>
                      <span className="inline-flex items-center rounded-full border border-zinc-200 bg-white px-2.5 py-0.5 text-[11px] font-bold text-zinc-800 tabular-nums">
                        {commissionTier.isNewRating || !(commissionTier.partnerReviewsCount && commissionTier.partnerReviewsCount >= 5)
                          ? t("New (<5 reviews)", "New (<5 reviews)")
                          : `${Number(commissionTier.partnerRating || 0).toFixed(1)}★ (${commissionTier.partnerReviewsCount})`}
                      </span>
                      <span className="rounded-full bg-zinc-900 px-2.5 py-0.5 text-[11px] font-bold text-white tabular-nums">
                        {t("Effective Commission", "Effective Commission")}: {commissionTier.commissionRatePct}%
                      </span>
                    </div>
                    <p className="text-xs text-zinc-600">
                      {commissionTier.ratingBenefitText ||
                        t(
                          "Maintain 4.7★+ rating across 5+ verified orders to unlock -1.5% commission discount & ₹5/order quality bonus.",
                          "Maintain 4.7★+ rating across 5+ verified orders to unlock -1.5% commission discount & ₹5/order quality bonus."
                        )}
                    </p>
                  </div>
                  {(commissionTier.qualityBonusPerOrder ?? 0) > 0 && (
                    <div className="shrink-0 rounded-xl border border-emerald-200 bg-white px-3.5 py-2 text-right">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">
                        {t("Quality Bonus", "Quality Bonus")}
                      </p>
                      <p className="font-mono text-sm font-black text-emerald-700">
                        +₹{commissionTier.qualityBonusPerOrder}/{t("order", "order")}
                      </p>
                    </div>
                  )}
                </section>
              )}

              {/* VIEW 1: SETTLEMENT PASSBOOK */}
              {activeSubTab === "passbook" ? (
                <div className="space-y-3">
                  {/* Toolbar */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="inline-flex rounded-xl border border-zinc-200 bg-zinc-100/80 p-1 gap-1">
                        <button
                          type="button"
                          onClick={() => setPassbookViewMode("cycles")}
                          className={`rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                            passbookViewMode === "cycles"
                              ? "bg-white text-zinc-950 shadow-2xs"
                              : "text-zinc-600 hover:text-zinc-950"
                          }`}
                        >
                          By Settlement Cycle
                        </button>
                        <button
                          type="button"
                          onClick={() => setPassbookViewMode("orders")}
                          className={`rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                            passbookViewMode === "orders"
                              ? "bg-white text-zinc-950 shadow-2xs"
                              : "text-zinc-600 hover:text-zinc-950"
                          }`}
                        >
                          By Individual Order
                        </button>
                      </div>

                      <div className="inline-flex rounded-xl border border-zinc-200 bg-zinc-100/80 p-1 gap-1">
                        {[
                          { id: "all", label: "All" },
                          { id: "settled", label: "Settled" },
                          { id: "processing", label: "Accruing" },
                        ].map((s) => (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() => setStatusFilter(s.id as any)}
                            className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold cursor-pointer ${
                              statusFilter === s.id
                                ? "bg-white text-zinc-950 shadow-2xs"
                                : "text-zinc-600 hover:text-zinc-950"
                            }`}
                          >
                            {s.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Blank Search Input */}
                    <div className="relative w-full sm:w-64">
                      <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-zinc-400" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder=""
                        aria-label="Search settlements or orders"
                        className="h-9 w-full rounded-xl border border-zinc-200 bg-white pl-8.5 pr-8 text-xs font-semibold text-zinc-950 focus:border-zinc-900 focus:outline-hidden"
                      />
                      {searchQuery ? (
                        <button
                          type="button"
                          onClick={() => setSearchQuery("")}
                          aria-label="Clear search"
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-800 cursor-pointer"
                        >
                          <X className="size-3.5" />
                        </button>
                      ) : null}
                    </div>
                  </div>

                  {/* Cycles List (One Screen Fit — Zero Horizontal Slide + View Button) */}
                  {passbookViewMode === "cycles" ? (
                    <div className="rounded-2xl border border-zinc-200 bg-white overflow-hidden divide-y divide-zinc-100 text-xs">
                      <div className="flex items-center justify-between bg-zinc-50/90 px-4 py-2.5 text-[10px] font-bold uppercase tracking-wider text-zinc-500">
                        <span>Period &amp; UTR</span>
                        <span>Payout &amp; View</span>
                      </div>

                      {filteredCycles.length === 0 ? (
                        <div className="py-10 text-center text-zinc-500">
                          No settlement cycles found.
                        </div>
                      ) : (
                        filteredCycles.map((cycle) => {
                          const normCycleStatus = (cycle.status || "").toUpperCase();
                          const isSettled =
                            normCycleStatus === "SETTLED" || normCycleStatus === "PAID";
                          const isPendingAdmin = normCycleStatus === "PENDING" || normCycleStatus === "UNPAID";
                          return (
                            <div
                              key={cycle.id}
                              onClick={() => setSelectedCycleForAudit(cycle.cycleId)}
                              className="flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-zinc-50/80 transition-colors cursor-pointer"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span
                                    className={`rounded-full border px-2 py-0.5 text-[10px] font-bold shrink-0 ${
                                      isSettled
                                        ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                        : "border-amber-200 bg-amber-50 text-amber-800"
                                    }`}
                                  >
                                    {isSettled ? "Settled" : isPendingAdmin ? "Pending Admin" : "Accruing"}
                                  </span>
                                  <span className="font-bold text-zinc-950 tabular-nums truncate">
                                    {formatDateMonthOnly(cycle.period)}
                                  </span>
                                </div>
                                <div className="mt-1 flex items-center gap-2 text-[11px] text-zinc-500 tabular-nums">
                                  <span className="truncate">
                                    {cycle.utr
                                      ? `UTR: ${cycle.utr}`
                                      : `${cycle.orderCount} orders · Est. ${formatDateMonthOnly(cycle.date)}`}
                                  </span>
                                  {cycle.utr ? (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        copyToClipboard(cycle.utr || "", "UTR");
                                      }}
                                      className="shrink-0 rounded border border-zinc-200 bg-zinc-50 px-1.5 py-0.2 text-[9.5px] font-semibold text-zinc-700 hover:bg-zinc-100 cursor-pointer"
                                    >
                                      Copy
                                    </button>
                                  ) : null}
                                </div>
                              </div>

                              <div
                                className="flex items-center gap-2.5 shrink-0"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <div className="text-right tabular-nums">
                                  <div
                                    className={`text-sm font-bold ${
                                      isSettled ? "text-emerald-700" : "text-zinc-950"
                                    }`}
                                  >
                                    {inr(cycle.netCredit)}
                                  </div>
                                  <div className="text-[10px] text-zinc-500">
                                    {formatDateMonthOnly(cycle.date)}
                                  </div>
                                </div>

                                <button
                                  type="button"
                                  disabled={downloadingId === `pdf-${cycle.cycleId}`}
                                  onClick={() => handleDownloadCyclePdf(cycle.cycleId)}
                                  className="inline-flex items-center gap-1 rounded-xl border border-zinc-200 bg-white hover:bg-zinc-50 px-2.5 py-1.5 text-[11px] font-semibold text-zinc-800 cursor-pointer disabled:opacity-50"
                                >
                                  <Download className="size-3" />
                                  {downloadingId === `pdf-${cycle.cycleId}` ? "..." : "PDF"}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setSelectedCycleForAudit(cycle.cycleId)}
                                  className="inline-flex items-center gap-1 rounded-xl bg-zinc-900 hover:bg-zinc-800 px-3 py-1.5 text-[11px] font-semibold text-white cursor-pointer"
                                >
                                  <Eye className="size-3" />
                                  View
                                </button>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  ) : (
                    /* Individual Orders Ledger (Single-Screen Responsive Rows + View Modal) */
                    <div className="rounded-2xl border border-zinc-200 bg-white overflow-hidden divide-y divide-zinc-100 text-xs">
                      <div className="flex items-center justify-between bg-zinc-50/90 px-4 py-2.5 text-[10px] font-bold uppercase tracking-wider text-zinc-500">
                        <span>Order &amp; UTR</span>
                        <span>Net &amp; View</span>
                      </div>

                      {filteredOrders.length === 0 ? (
                        <div className="py-10 text-center text-zinc-500">
                          No order settlements found.
                        </div>
                      ) : (
                        filteredOrders.map((ord) => {
                          const settled =
                            Boolean(ord.isSettled) ||
                            ord.settlementStatus === "PAID" ||
                            ord.settlementStatus === "SETTLED";
                          const pendingAdmin = !settled && ord.settlementStatus === "PENDING";
                          return (
                            <div
                              key={ord.orderId}
                              onClick={() => setSelectedOrderForView(ord)}
                              className="flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-zinc-50/70 cursor-pointer"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5">
                                  <span className="font-bold text-zinc-950 tabular-nums">
                                    #{ord.orderCode}
                                  </span>
                                  <span
                                    className={`rounded-full border px-2 py-0.2 text-[9.5px] font-bold shrink-0 ${
                                      settled
                                        ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                        : "border-amber-200 bg-amber-50 text-amber-800"
                                    }`}
                                  >
                                    {settled ? "Settled" : pendingAdmin ? "Pending Admin" : "Accruing"}
                                  </span>
                                </div>
                                <div className="mt-1 text-[11px] font-medium text-zinc-500 truncate tabular-nums">
                                  {ord.date} ·{" "}
                                  {ord.utr
                                    ? `UTR ${ord.utr}`
                                    : formatDateMonthOnly(ord.cyclePeriod || "Current")}
                                </div>
                              </div>

                              <div
                                className="flex items-center gap-2.5 shrink-0"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <span
                                  className={`font-bold text-sm tabular-nums ${
                                    settled ? "text-emerald-700" : "text-zinc-950"
                                  }`}
                                >
                                  {inr(ord.netEarning)}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setSelectedOrderForView(ord)}
                                  className="inline-flex items-center gap-1 rounded-xl border border-zinc-200 bg-white hover:bg-zinc-50 px-2.5 py-1.5 text-[11px] font-semibold text-zinc-800 cursor-pointer"
                                >
                                  <Eye className="size-3" />
                                  View
                                </button>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  )}
                </div>
              ) : null}

              {/* VIEW 2: CASHFLOW & MARGIN TRENDS (100% Real Supabase Wiring) */}
              {activeSubTab === "trends" ? (
                <div className="space-y-4">
                  {/* Realized Cashflow Summary Strip */}
                  <div className="grid grid-cols-3 gap-2.5 sm:gap-4">
                    <div className="rounded-2xl border border-zinc-200 bg-white p-3.5 sm:p-4">
                      <p className="text-[10.5px] font-semibold uppercase tracking-wider text-zinc-500">
                        Realized Gross
                      </p>
                      <p className="mt-1 text-base sm:text-xl font-bold text-zinc-950 tabular-nums">
                        {inr(realizedGrossTotal)}
                      </p>
                    </div>
                    <div className="rounded-2xl border border-zinc-200 bg-white p-3.5 sm:p-4">
                      <p className="text-[10.5px] font-semibold uppercase tracking-wider text-zinc-500">
                        Fee &amp; Tax
                      </p>
                      <p className="mt-1 text-base sm:text-xl font-bold text-rose-600 tabular-nums">
                        -{inr(realizedCommissionTotal + realizedTaxTotal)}
                      </p>
                    </div>
                    <div className="rounded-2xl border border-zinc-200 bg-white p-3.5 sm:p-4">
                      <p className="text-[10.5px] font-semibold uppercase tracking-wider text-zinc-500">
                        Net Cashflow
                      </p>
                      <p className="mt-1 text-base sm:text-xl font-bold text-emerald-700 tabular-nums">
                        {inr(realizedNetTotal)}
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                    <section className="lg:col-span-8 rounded-2xl border border-zinc-200 bg-white p-5 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h2 className="text-sm font-bold text-zinc-950">Daily Payout Trajectory</h2>
                          <p className="text-[11px] font-medium text-zinc-500 mt-0.5 tabular-nums">
                            {hoveredDayIdx !== null && chartPoints[hoveredDayIdx]
                              ? `${chartPoints[hoveredDayIdx]!.item.label}: Net ${inr(
                                  chartPoints[hoveredDayIdx]!.item.netPayout
                                )} · Gross ${inr(
                                  chartPoints[hoveredDayIdx]!.item.grossAmount
                                )} (${chartPoints[hoveredDayIdx]!.item.orderCount} orders)`
                              : "Net store credits across recent settlement days"}
                          </p>
                        </div>
                      </div>

                      {chartPoints.length > 0 ? (
                        <>
                          <svg
                            viewBox="0 0 620 165"
                            className="w-full h-44 overflow-visible"
                            onMouseLeave={() => setHoveredDayIdx(null)}
                          >
                            <defs>
                              <linearGradient id="payoutAreaGrad" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="0%" stopColor="#059669" stopOpacity="0.18" />
                                <stop offset="100%" stopColor="#059669" stopOpacity="0" />
                              </linearGradient>
                            </defs>
                            {[20, 82, 143].map((yPos) => (
                              <line
                                key={yPos}
                                x1="20"
                                y1={yPos}
                                x2="600"
                                y2={yPos}
                                stroke="#E4E4E7"
                                strokeDasharray="3 4"
                              />
                            ))}
                            {areaPath ? <path d={areaPath} fill="url(#payoutAreaGrad)" /> : null}
                            {linePath ? (
                              <path
                                d={linePath}
                                fill="none"
                                stroke="#059669"
                                strokeWidth="2.4"
                                strokeLinecap="round"
                              />
                            ) : null}
                            {chartPoints.map((pt, idx) => (
                              <g key={idx}>
                                <rect
                                  x={pt.x - 16}
                                  y={0}
                                  width={32}
                                  height={165}
                                  fill="transparent"
                                  className="cursor-pointer"
                                  onMouseEnter={() => setHoveredDayIdx(idx)}
                                  onClick={() => setHoveredDayIdx(idx)}
                                />
                                <circle
                                  cx={pt.x}
                                  cy={pt.y}
                                  r={hoveredDayIdx === idx ? 5 : 3.5}
                                  fill="#059669"
                                  stroke="#fff"
                                  strokeWidth="1.5"
                                />
                              </g>
                            ))}
                          </svg>
                          <div className="flex justify-between px-2 text-[10px] font-semibold text-zinc-400 tabular-nums">
                            {dailyTrend.map((d, i) => (
                              <span key={i}>{d.label}</span>
                            ))}
                          </div>
                        </>
                      ) : (
                        <div className="py-12 text-center text-xs text-zinc-500">
                          Daily trend curve will populate once order payouts record.
                        </div>
                      )}
                    </section>

                    <section className="lg:col-span-4 rounded-2xl border border-zinc-200 bg-white p-5 space-y-5">
                      <div>
                        <h2 className="text-sm font-bold text-zinc-950">Take-Home Margin Split</h2>
                        <p className="text-[11px] font-medium text-zinc-500 mt-0.5 tabular-nums">
                          {realizedGrossTotal > 0
                            ? `Realized across ${inr(realizedGrossTotal)} billed`
                            : "Live margin distribution per ₹100 billed"}
                        </p>
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex justify-between text-xs font-bold tabular-nums">
                          <span>Net Store Payout</span>
                          <span className="text-emerald-700">
                            {realizedNetTotal > 0 ? `${inr(realizedNetTotal)} · ` : ""}
                            {takeHomePct}%
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-zinc-100 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-emerald-600"
                            style={{ width: `${takeHomePct}%` }}
                          />
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex justify-between text-xs font-semibold tabular-nums">
                          <span>Platform Commission</span>
                          <span>
                            {realizedCommissionTotal > 0 ? `${inr(realizedCommissionTotal)} · ` : ""}
                            {commissionPct}%
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-zinc-100 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-zinc-900"
                            style={{ width: `${commissionPct}%` }}
                          />
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex justify-between text-xs font-semibold tabular-nums">
                          <span>Statutory TCS / GST</span>
                          <span>
                            {realizedTaxTotal > 0 ? `${inr(realizedTaxTotal)} · ` : ""}
                            {tcsPct}%
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-zinc-100 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-zinc-400"
                            style={{ width: `${tcsPct}%` }}
                          />
                        </div>
                      </div>
                    </section>
                  </div>
                </div>
              ) : null}

              {/* VIEW 3: GST & TAX INVOICES (Zero Horizontal Slide + View Details) */}
              {activeSubTab === "invoices" ? (
                <div className="space-y-4">
                  {/* Monthly Platform Commission GST Invoices */}
                  <section className="rounded-2xl border border-zinc-200 bg-white overflow-hidden divide-y divide-zinc-100 text-xs">
                    <div className="px-4 sm:px-5 py-3.5">
                      <h2 className="text-sm font-bold text-zinc-950">
                        Monthly Commission GST Invoices
                      </h2>
                      <p className="text-[11px] font-medium text-zinc-500 mt-0.5">
                        Platform commission &amp; 18% GST input credit statements
                      </p>
                    </div>

                    {invoices.length === 0 ? (
                      <div className="py-8 text-center text-zinc-500">
                        Monthly GST commission invoices will appear here.
                      </div>
                    ) : (
                      invoices.map((inv) => (
                        <div
                          key={inv.invoiceNumber}
                          onClick={() => setSelectedInvoiceForView(inv)}
                          className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3.5 hover:bg-zinc-50/70 cursor-pointer"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="font-bold text-zinc-950 tabular-nums truncate">
                              {inv.invoiceNumber}
                            </div>
                            <div className="mt-0.5 text-[11px] text-zinc-500 tabular-nums">
                              {inv.period} · Fee {inr(inv.amount)} · GST {inr(inv.gstAmount)}
                            </div>
                          </div>
                          <div
                            className="flex items-center gap-1.5 shrink-0"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              onClick={() => setSelectedInvoiceForView(inv)}
                              className="inline-flex items-center gap-1 rounded-xl border border-zinc-200 bg-white hover:bg-zinc-50 px-2.5 py-1.5 text-[11px] font-semibold text-zinc-800 cursor-pointer"
                            >
                              <Eye className="size-3" />
                              View
                            </button>
                            <button
                              type="button"
                              disabled={downloadingId === `comm-xls-${inv.invoiceNumber}`}
                              onClick={() => handleDownloadCommissionExcel(inv)}
                              className="inline-flex items-center gap-1 rounded-xl border border-zinc-200 bg-white hover:bg-zinc-50 px-2.5 py-1.5 text-[11px] font-semibold text-zinc-800 cursor-pointer disabled:opacity-50"
                            >
                              {downloadingId === `comm-xls-${inv.invoiceNumber}` ? "..." : "CSV"}
                            </button>
                            <button
                              type="button"
                              disabled={downloadingId === `comm-pdf-${inv.invoiceNumber}`}
                              onClick={() => handleDownloadCommissionPdf(inv)}
                              className="inline-flex items-center gap-1 rounded-xl bg-zinc-900 hover:bg-zinc-800 px-2.5 py-1.5 text-[11px] font-semibold text-white cursor-pointer disabled:opacity-50"
                            >
                              <Download className="size-3" />
                              {downloadingId === `comm-pdf-${inv.invoiceNumber}` ? "..." : "PDF"}
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </section>

                  {/* Order-Wise Tax Invoices (One-Screen Responsive Rows + View) */}
                  <section className="rounded-2xl border border-zinc-200 bg-white overflow-hidden divide-y divide-zinc-100 text-xs">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-4 sm:px-5 py-3.5">
                      <h2 className="text-sm font-bold text-zinc-950">Order-Wise Tax Invoices</h2>
                      <div className="relative w-full sm:w-64">
                        <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-zinc-400" />
                        <input
                          type="text"
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          placeholder=""
                          aria-label="Search order invoices"
                          className="h-9 w-full rounded-xl border border-zinc-200 bg-zinc-50/70 focus:bg-white pl-8.5 pr-8 text-xs font-semibold text-zinc-950 focus:border-zinc-900 focus:outline-hidden"
                        />
                        {searchQuery ? (
                          <button
                            type="button"
                            onClick={() => setSearchQuery("")}
                            aria-label="Clear search"
                            className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-800 cursor-pointer"
                          >
                            <X className="size-3.5" />
                          </button>
                        ) : null}
                      </div>
                    </div>

                    {filteredOrderInvoices.length === 0 ? (
                      <div className="py-8 text-center text-zinc-500">
                        No order invoices matched.
                      </div>
                    ) : (
                      filteredOrderInvoices.map((inv) => (
                        <div
                          key={inv.invoiceNumber}
                          onClick={() => setSelectedInvoiceForView(inv)}
                          className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3.5 hover:bg-zinc-50/70 cursor-pointer"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="font-bold text-zinc-950 tabular-nums truncate">
                              {inv.invoiceNumber}
                            </div>
                            <div className="mt-0.5 text-[11px] text-zinc-500 truncate tabular-nums">
                              {inv.orderNumber ? `#${inv.orderNumber} · ` : ""}
                              {inv.date || inv.period || "—"} · GST {inr(inv.gstAmount || 0)}
                            </div>
                          </div>
                          <div
                            className="flex items-center gap-2 shrink-0"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <span className="font-bold text-zinc-950 tabular-nums">
                              {inr(inv.amount)}
                            </span>
                            <button
                              type="button"
                              onClick={() => setSelectedInvoiceForView(inv)}
                              className="inline-flex items-center gap-1 rounded-xl border border-zinc-200 bg-white hover:bg-zinc-50 px-2.5 py-1.5 text-[11px] font-semibold text-zinc-800 cursor-pointer"
                            >
                              <Eye className="size-3" />
                              View
                            </button>
                            <button
                              type="button"
                              disabled={downloadingId === inv.invoiceNumber}
                              onClick={() => handleDownloadOrderInvoicePdf(inv)}
                              className="inline-flex items-center gap-1 rounded-xl bg-zinc-900 hover:bg-zinc-800 px-2.5 py-1.5 text-[11px] font-semibold text-white cursor-pointer disabled:opacity-50"
                            >
                              <Download className="size-3" />
                              {downloadingId === inv.invoiceNumber ? "..." : "PDF"}
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </section>
                </div>
              ) : null}

              {/* Individual Order Breakdown View Modal */}
              {selectedOrderForView ? (
                <div
                  className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-4"
                  onClick={(e) => {
                    if (e.target === e.currentTarget) setSelectedOrderForView(null);
                  }}
                >
                  <div className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-5 space-y-4 shadow-xl text-xs">
                    <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
                      <div>
                        <h3 className="text-sm font-bold text-zinc-950 tabular-nums">
                          Order #{selectedOrderForView.orderCode}
                        </h3>
                        <p className="text-[11px] text-zinc-500 mt-0.5">
                          {selectedOrderForView.date} · {formatDateMonthOnly(selectedOrderForView.cyclePeriod || "Current")}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedOrderForView(null)}
                        className="flex size-8 items-center justify-center rounded-full border border-zinc-200 text-zinc-600 hover:bg-zinc-50 cursor-pointer"
                      >
                        <X className="size-4" />
                      </button>
                    </div>

                    <div className="space-y-2.5">
                      <div className="flex justify-between">
                        <span className="text-zinc-500">Order Gross Value</span>
                        <span className="font-semibold text-zinc-950 tabular-nums">{inr(selectedOrderForView.grossValue)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-zinc-500">Platform Commission</span>
                        <span className="font-semibold text-rose-600 tabular-nums">-{inr(selectedOrderForView.commission || 0)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-zinc-500">GST on Commission &amp; TCS</span>
                        <span className="font-semibold text-rose-600 tabular-nums">
                          -{inr((selectedOrderForView.gstOnCommission || 0) + (selectedOrderForView.tcsGst || 0))}
                        </span>
                      </div>
                      <div className="flex justify-between pt-2.5 border-t border-zinc-200 font-bold text-sm">
                        <span>Net Settled Earning</span>
                        <span className="text-emerald-700 tabular-nums">{inr(selectedOrderForView.netEarning)}</span>
                      </div>
                      {selectedOrderForView.utr ? (
                        <div className="flex items-center justify-between rounded-xl border border-dashed border-zinc-200 bg-zinc-50 px-3 py-2">
                          <span className="font-semibold text-zinc-700 tabular-nums">UTR: {selectedOrderForView.utr}</span>
                          <button
                            type="button"
                            onClick={() => copyToClipboard(selectedOrderForView.utr || "", "UTR")}
                            className="font-bold text-zinc-900 hover:underline cursor-pointer"
                          >
                            Copy
                          </button>
                        </div>
                      ) : null}

                      <div className="pt-2 border-t border-zinc-100">
                        <button
                          type="button"
                          disabled={downloadingId === `ord-${selectedOrderForView.orderCode}`}
                          onClick={async () => {
                            const key = `ord-${selectedOrderForView.orderCode}`;
                            setDownloadingId(key);
                            try {
                              await downloadPartnerInvoicePdfBlob(
                                selectedOrderForView.orderCode || selectedOrderForView.orderId,
                                `QuickPress-Invoice-${selectedOrderForView.orderCode}.pdf`
                              );
                              toast.success(`Invoice #${selectedOrderForView.orderCode} downloaded`);
                            } catch (err: any) {
                              toast.error(err?.message || "Failed to download order invoice");
                            } finally {
                              setDownloadingId(null);
                            }
                          }}
                          className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 py-2.5 text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
                        >
                          <Download className="size-3.5" />
                          {downloadingId === `ord-${selectedOrderForView.orderCode}` ? "Downloading..." : "Download Tax Invoice PDF"}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              ) : null}

              {/* GST & Tax Invoice View Modal */}
              {selectedInvoiceForView ? (
                <div
                  className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-4"
                  onClick={(e) => {
                    if (e.target === e.currentTarget) setSelectedInvoiceForView(null);
                  }}
                >
                  <div className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-5 space-y-4 shadow-xl text-xs">
                    <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
                      <div className="min-w-0 pr-2">
                        <h3 className="text-sm font-bold text-zinc-950 truncate tabular-nums">
                          {selectedInvoiceForView.invoiceNumber}
                        </h3>
                        <p className="text-[11px] text-zinc-500 mt-0.5 truncate">
                          {selectedInvoiceForView.type}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedInvoiceForView(null)}
                        className="flex size-8 shrink-0 items-center justify-center rounded-full border border-zinc-200 text-zinc-600 hover:bg-zinc-50 cursor-pointer"
                      >
                        <X className="size-4" />
                      </button>
                    </div>

                    <div className="space-y-2.5">
                      <div className="flex justify-between">
                        <span className="text-zinc-500">Period / Date</span>
                        <span className="font-semibold text-zinc-950 tabular-nums">
                          {selectedInvoiceForView.period || selectedInvoiceForView.date}
                        </span>
                      </div>
                      {selectedInvoiceForView.orderNumber ? (
                        <div className="flex justify-between">
                          <span className="text-zinc-500">Order ID</span>
                          <span className="font-semibold text-zinc-950 tabular-nums">#{selectedInvoiceForView.orderNumber}</span>
                        </div>
                      ) : null}
                      <div className="flex justify-between">
                        <span className="text-zinc-500">Taxable / Fee Amount</span>
                        <span className="font-semibold text-zinc-950 tabular-nums">{inr(selectedInvoiceForView.amount)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-zinc-500">GST Amount</span>
                        <span className="font-bold text-emerald-700 tabular-nums">{inr(selectedInvoiceForView.gstAmount || 0)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-zinc-500">Status</span>
                        <span className="font-bold text-zinc-950">{selectedInvoiceForView.status}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 pt-2 border-t border-zinc-100">
                      {selectedInvoiceForView.downloadUrl?.includes("commission-invoices") ? (
                        <>
                          <button
                            type="button"
                            disabled={downloadingId === `comm-pdf-${selectedInvoiceForView.invoiceNumber}`}
                            onClick={() => handleDownloadCommissionPdf(selectedInvoiceForView)}
                            className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 py-2.5 text-xs font-semibold text-white cursor-pointer"
                          >
                            <Download className="size-3.5" />
                            Download PDF
                          </button>
                          <button
                            type="button"
                            disabled={downloadingId === `comm-xls-${selectedInvoiceForView.invoiceNumber}`}
                            onClick={() => handleDownloadCommissionExcel(selectedInvoiceForView)}
                            className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-zinc-200 bg-white hover:bg-zinc-50 py-2.5 text-xs font-semibold text-zinc-800 cursor-pointer"
                          >
                            Excel
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          disabled={downloadingId === selectedInvoiceForView.invoiceNumber}
                          onClick={() => handleDownloadOrderInvoicePdf(selectedInvoiceForView)}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 py-2.5 text-xs font-semibold text-white cursor-pointer"
                        >
                          <Download className="size-3.5" />
                          Download Tax Invoice PDF
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ) : null}
            </>
          )}
        </div>
      </div>
      <Toaster />
    </PartnerLayout>
  );
}

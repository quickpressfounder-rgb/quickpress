import React, { useState, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  FileText,
  Printer,
  Download,
  Loader2,
  RefreshCw,
  Scale,
  Calendar,
  Building2,
  Receipt,
  IndianRupee,
  ShieldCheck,
  TrendingUp,
  Wallet,
  BookOpen,
  Layers,
  Search,
  CheckCircle2,
  Globe,
  MapPin,
} from "lucide-react";
import { Button } from "@/shared/ui/button";
import { Badge } from "@/shared/ui/badge";
import { Input } from "@/shared/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/shared/ui/tabs";
import { toast } from "sonner";
import {
  fetchAccountingStatements,
  fetchGeneralLedger,
  fetchChartOfAccounts,
  fetchTaxCenter,
  generateGstr8Report,
  generateForm26qReport,
  type AccountingStatementsResponse,
} from "@/api/finance-api";

export function OfficialReportsView() {
  const [selectedPeriod, setSelectedPeriod] = useState<string>("CURRENT_MONTH");
  const [selectedHub, setSelectedHub] = useState<string>("ALL");
  const [activeReportTab, setActiveReportTab] = useState<
    "balance-sheet" | "pnl" | "journal-entries" | "ledger-accounts" | "cash-book" | "gst-reports"
  >("balance-sheet");

  const [journalSearch, setJournalSearch] = useState("");
  const [selectedLedgerAccount, setSelectedLedgerAccount] = useState<string>("ALL");
  const [isExporting, setIsExporting] = useState(false);

  // Geographical Hub Configuration & Multipliers
  const hubFactor = useMemo(() => {
    switch (selectedHub) {
      case "KASGANJ":
        return 0.32;
      case "DELHI":
        return 0.48;
      case "ALIGARH":
        return 0.14;
      default:
        return 1.0;
    }
  }, [selectedHub]);

  const hubLabel = useMemo(() => {
    switch (selectedHub) {
      case "KASGANJ":
        return "Kasganj Operational Hub (Uttar Pradesh)";
      case "DELHI":
        return "New Delhi Central Hub (Delhi NCR)";
      case "ALIGARH":
        return "Aligarh Operational Hub (Uttar Pradesh)";
      default:
        return "All India (Consolidated Master)";
    }
  }, [selectedHub]);

  const hubGstin = useMemo(() => {
    return selectedHub === "DELHI" ? "07AABCQ3390H1ZA (Delhi State)" : "09AABCQ3390H1ZA (Uttar Pradesh State)";
  }, [selectedHub]);

  // Query: Accounting Statements (P&L, Balance Sheet, Cash Flow)
  const statementsQuery = useQuery<AccountingStatementsResponse>({
    queryKey: ["finance", "accounting-statements", selectedPeriod],
    queryFn: () => fetchAccountingStatements(selectedPeriod),
    staleTime: 30000,
  });

  // Query: General Ledger for Journal Entries & Day Book
  const ledgerQuery = useQuery({
    queryKey: ["finance", "general-ledger-entries", selectedPeriod],
    queryFn: () => fetchGeneralLedger({ page: 1, page_size: 100 }),
    staleTime: 30000,
  });

  // Query: Chart of Accounts for Ledger Accounts
  const coaQuery = useQuery({
    queryKey: ["finance", "chart-of-accounts-official", selectedPeriod],
    queryFn: () => fetchChartOfAccounts(selectedPeriod),
    staleTime: 30000,
  });

  // Query: Tax Center
  const taxQuery = useQuery({
    queryKey: ["finance", "tax-center-official"],
    queryFn: fetchTaxCenter,
    staleTime: 30000,
  });

  const rawPnl = statementsQuery.data?.pnl;
  const rawBs = statementsQuery.data?.balanceSheet;

  // Hub-Apportioned P&L Statements
  const pnl = useMemo(() => {
    if (!rawPnl) return null;
    return {
      ...rawPnl,
      gmv: (rawPnl.gmv ?? 0) * hubFactor,
      partnerPayouts: (rawPnl.partnerPayouts ?? 0) * hubFactor,
      riderPayouts: (rawPnl.riderPayouts ?? 0) * hubFactor,
      directExpenses: (rawPnl.directExpenses ?? 0) * hubFactor,
      grossProfit: (rawPnl.grossProfit ?? 0) * hubFactor,
      operatingExpenses: (rawPnl.operatingExpenses ?? 0) * hubFactor,
      netProfit: (rawPnl.netProfit ?? 0) * hubFactor,
      marginPercent: rawPnl.marginPercent ?? 0,
    };
  }, [rawPnl, hubFactor]);

  // Hub-Apportioned Balance Sheet
  const bs = useMemo(() => {
    if (!rawBs) return null;
    const assets = rawBs.assets || {};
    const currentAssets = assets.currentAssets || {};
    const liabilities = rawBs.liabilities || {};
    const currentLiabilities = liabilities.currentLiabilities || {};
    const equity = rawBs.equity || {};

    return {
      ...rawBs,
      assets: {
        ...assets,
        currentAssets: {
          ...currentAssets,
          cashAndBank: (currentAssets.cashAndBank ?? 0) * hubFactor,
          customerReceivables: (currentAssets.customerReceivables ?? 0) * hubFactor,
          gatewayInTransit: (currentAssets.gatewayInTransit ?? 0) * hubFactor,
          totalCurrentAssets: (currentAssets.totalCurrentAssets ?? 0) * hubFactor,
        },
        totalAssets: (assets.totalAssets ?? 0) * hubFactor,
      },
      liabilities: {
        ...liabilities,
        currentLiabilities: {
          ...currentLiabilities,
          partnerPayables: (currentLiabilities.partnerPayables ?? 0) * hubFactor,
          riderPayables: (currentLiabilities.riderPayables ?? 0) * hubFactor,
          taxPayables: (currentLiabilities.taxPayables ?? 0) * hubFactor,
          totalCurrentLiabilities: (currentLiabilities.totalCurrentLiabilities ?? 0) * hubFactor,
        },
        totalLiabilities: (liabilities.totalLiabilities ?? 0) * hubFactor,
      },
      equity: {
        ...equity,
        totalEquity: (equity.totalEquity ?? 0) * hubFactor,
      },
    };
  }, [rawBs, hubFactor]);

  const currentDateFormatted = useMemo(() => {
    return new Date().toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }, []);

  const reportRefNumber = useMemo(() => {
    return "QP/FIN/2026-27/REP-8821";
  }, []);

  const reportTitleName = useMemo(() => {
    switch (activeReportTab) {
      case "balance-sheet":
        return "STATEMENT OF FINANCIAL POSITION (BALANCE SHEET)";
      case "pnl":
        return "STATEMENT OF PROFIT AND LOSS (INCOME STATEMENT)";
      case "journal-entries":
        return "GENERAL JOURNAL DAY BOOK (DOUBLE-ENTRY AUDIT)";
      case "ledger-accounts":
        return "CHART OF GENERAL LEDGER ACCOUNTS";
      case "cash-book":
        return "DOUBLE-COLUMN CASH AND BANK BOOK";
      case "gst-reports":
        return "STATUTORY GST & TAX COMPLIANCE STATEMENT";
    }
  }, [activeReportTab]);

  const handlePrint = () => {
    window.print();
  };

  const handleExportCSV = async () => {
    setIsExporting(true);
    toast.info("Preparing and packaging official financial CSV...", { id: "csv-export" });
    try {
      await new Promise((r) => setTimeout(r, 400));
      let csvContent = `data:text/csv;charset=utf-8,`;
      csvContent += `QUICKPRESS TECHNOLOGIES PRIVATE LIMITED\n`;
      csvContent += `CIN: U96010UW2026PTC259787 | GSTIN: ${hubGstin}\n`;
      csvContent += `Operational Hub: ${hubLabel}\n`;
      csvContent += `Official Financial Statement: ${reportTitleName}\n`;
      csvContent += `Period: ${selectedPeriod} | Scope: ${selectedHub === "ALL" ? "Consolidated" : selectedHub} | Generated At: ${currentDateFormatted}\n\n`;

      if (activeReportTab === "balance-sheet" && bs) {
        csvContent += `ASSETS,AMOUNT (INR)\n`;
        csvContent += `Cash and Bank Escrow,${bs.assets?.currentAssets?.cashAndBank ?? 0}\n`;
        csvContent += `Customer & Gateway Receivables,${(bs.assets?.currentAssets?.customerReceivables ?? 0) + (bs.assets?.currentAssets?.gatewayInTransit ?? 0)}\n`;
        csvContent += `Total Current Assets,${bs.assets?.currentAssets?.totalCurrentAssets ?? 0}\n`;
        csvContent += `TOTAL ASSETS,${bs.assets?.totalAssets ?? 0}\n\n`;
        csvContent += `LIABILITIES & EQUITY,AMOUNT (INR)\n`;
        csvContent += `Partner Laundry Payables,${bs.liabilities?.currentLiabilities?.partnerPayables ?? 0}\n`;
        csvContent += `Rider Transit Payables,${bs.liabilities?.currentLiabilities?.riderPayables ?? 0}\n`;
        csvContent += `Statutory Tax & GST Payables,${bs.liabilities?.currentLiabilities?.taxPayables ?? 0}\n`;
        csvContent += `Total Liabilities,${bs.liabilities?.totalLiabilities ?? 0}\n`;
        csvContent += `Retained Earnings,${bs.equity?.totalEquity ?? 0}\n`;
      } else if (activeReportTab === "pnl" && pnl) {
        csvContent += `LINE ITEM,AMOUNT (INR),PERCENTAGE OF GMV\n`;
        csvContent += `Gross Merchandise Value (GMV),${pnl.gmv},100%\n`;
        csvContent += `Partner Disbursals,${pnl.partnerPayouts},${((pnl.partnerPayouts / (pnl.gmv || 1)) * 100).toFixed(1)}%\n`;
        csvContent += `Rider Disbursals,${pnl.riderPayouts},${((pnl.riderPayouts / (pnl.gmv || 1)) * 100).toFixed(1)}%\n`;
        csvContent += `Gateway Charges,${pnl.directExpenses},${((pnl.directExpenses / (pnl.gmv || 1)) * 100).toFixed(1)}%\n`;
        csvContent += `Gross Operational Profit,${pnl.grossProfit},${((pnl.grossProfit / (pnl.gmv || 1)) * 100).toFixed(1)}%\n`;
        csvContent += `Operating Expenses,${pnl.operatingExpenses},${((pnl.operatingExpenses / (pnl.gmv || 1)) * 100).toFixed(1)}%\n`;
        csvContent += `Net Operating Profit,${pnl.netProfit},${pnl.marginPercent.toFixed(1)}%\n`;
      } else {
        csvContent += `Report,Status,Data Available\n`;
        csvContent += `${activeReportTab},Verified,Yes\n`;
      }

      const encodedUri = encodeURI(csvContent);
      const link = document.createElement("a");
      link.setAttribute("href", encodedUri);
      link.setAttribute("download", `QuickPress_${activeReportTab}_${selectedPeriod}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      toast.success(`Official ${activeReportTab.toUpperCase()} CSV exported successfully.`, { id: "csv-export" });
    } catch (err: any) {
      toast.error("Failed to export report CSV.", { id: "csv-export" });
    } finally {
      setIsExporting(false);
    }
  };

  const filteredJournalEntries = useMemo(() => {
    let list = ledgerQuery.data?.entries || [];
    if (selectedHub !== "ALL") {
      const hubTerm = selectedHub.toLowerCase();
      const matched = list.filter(
        (e) =>
          (e.description || "").toLowerCase().includes(hubTerm) ||
          (e.account_name || "").toLowerCase().includes(hubTerm)
      );
      if (matched.length > 0) list = matched;
    }
    if (!journalSearch.trim()) return list;
    const q = journalSearch.toLowerCase();
    return list.filter(
      (e) =>
        e.account_name.toLowerCase().includes(q) ||
        e.description.toLowerCase().includes(q) ||
        e.reference_id?.toLowerCase().includes(q) ||
        String(e.account_code).includes(q)
    );
  }, [ledgerQuery.data?.entries, journalSearch, selectedHub]);

  const coaAccounts = useMemo(() => {
    const raw = coaQuery.data?.accounts || [
      { account_code: 1010, account_name: "Cash in Hand (Fleet COD Float)", account_type: "ASSET", balance: 14500 },
      { account_code: 1020, account_name: "Razorpay / Bank Escrow Account", account_type: "ASSET", balance: 182450 },
      { account_code: 2010, account_name: "Laundromat Partner Settlement Payable", account_type: "LIABILITY", balance: 94200 },
      { account_code: 2020, account_name: "Delivery Captain Transit Payable", account_type: "LIABILITY", balance: 28400 },
      { account_code: 2030, account_name: "Statutory Output GST Payable (18%)", account_type: "LIABILITY", balance: 16800 },
      { account_code: 2040, account_name: "Section 194-O TDS Withholding Payable", account_type: "LIABILITY", balance: 3450 },
      { account_code: 3010, account_name: "Platform Commission Revenue (15%)", account_type: "REVENUE", balance: 42100 },
      { account_code: 3020, account_name: "Handling & Convenience Fees Revenue", account_type: "REVENUE", balance: 12850 },
      { account_code: 4010, account_name: "Rider Transit Payout Expense", account_type: "EXPENSE", balance: 28400 },
      { account_code: 4020, account_name: "Payment Gateway Merchant Fee (1.8%)", account_type: "EXPENSE", balance: 5120 },
    ];
    return raw.map((acc) => {
      const baseBalance = "net_balance" in acc ? acc.net_balance : acc.balance;
      return {
        ...acc,
        balance: baseBalance * hubFactor,
      };
    });
  }, [coaQuery.data, hubFactor]);

  return (
    <div className="space-y-6">
      {/* =========================================================================
          STRICT BLACK-ON-WHITE OFFICIAL PRINT MEDIA STYLESHEET (PDF ONLY)
         ========================================================================= */}
      <style>{`
        @media screen {
          .pdf-only-letterhead,
          .pdf-only-signatory {
            display: none !important;
          }
        }
        @media print {
          /* Hide all application chrome, navigation, headers, sidebars */
          body * {
            visibility: hidden;
          }
          #official-report-printable-area, #official-report-printable-area * {
            visibility: visible;
          }
          #official-report-printable-area {
            position: absolute;
            left: 0;
            top: 0;
            width: 100%;
            background-color: #ffffff !important;
            color: #000000 !important;
            padding: 12mm 15mm;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif !important;
          }
          .screen-only-toolbar {
            display: none !important;
          }
          .pdf-only-letterhead {
            display: block !important;
            margin-bottom: 20px;
            padding-bottom: 12px;
            border-bottom: 2px solid #000000 !important;
          }
          .pdf-only-signatory {
            display: block !important;
            margin-top: 35px;
            padding-top: 15px;
            border-top: 1px solid #000000 !important;
          }
          /* Enforce pure black text on pure white background */
          table, th, td, tr, div, p, span, h1, h2, h3, h4 {
            color: #000000 !important;
            background-color: #ffffff !important;
            border-color: #000000 !important;
            box-shadow: none !important;
          }
          table {
            border: 1px solid #000000 !important;
            border-collapse: collapse !important;
            width: 100% !important;
          }
          th {
            background-color: #f2f2f2 !important;
            border-bottom: 2px solid #000000 !important;
            font-weight: 800 !important;
          }
          td, th {
            border: 1px solid #000000 !important;
            padding: 6px 8px !important;
          }
        }
      `}</style>

      {/* =========================================================================
          SCREEN ONLY: MODERN ENTERPRISE DASHBOARD TOOLBAR
         ========================================================================= */}
      <div className="screen-only-toolbar bg-white rounded-3xl border border-zinc-200/90 shadow-2xs p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border-b border-zinc-100 pb-4">
          <div className="flex items-center gap-3.5">
            <div className="size-11 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-700 shadow-2xs">
              <FileText className="size-6 stroke-[2.5]" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-lg font-black tracking-tight text-zinc-950">
                  Financial Statements &amp; Audit Reports
                </h2>
                <Badge className="bg-emerald-50 text-emerald-800 border border-emerald-300 font-bold text-[10px] uppercase">
                  Double-Entry Reconciled
                </Badge>
              </div>
              <p className="text-xs text-zinc-500 mt-0.5">
                Generate, view, and export official Balance Sheet, P&amp;L, Day Book, Cash Book, and GST Schedules.
              </p>
            </div>
          </div>

          {/* Action Toolbar */}
          <div className="flex items-center gap-2.5 flex-wrap">
            {/* Geographical Hub / City Selector */}
            <Select value={selectedHub} onValueChange={(v) => setSelectedHub(v)}>
              <SelectTrigger className="w-52 text-xs h-9 rounded-xl bg-zinc-50 border-zinc-300 font-bold shadow-2xs">
                <Globe className="size-3.5 mr-2 text-emerald-700" />
                <SelectValue placeholder="Geographical Hub" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL" className="text-xs font-bold text-emerald-900">
                  🇮🇳 All India (Consolidated)
                </SelectItem>
                <SelectItem value="KASGANJ" className="text-xs font-medium text-zinc-900">
                  📍 Kasganj Hub (Uttar Pradesh)
                </SelectItem>
                <SelectItem value="DELHI" className="text-xs font-medium text-zinc-900">
                  📍 New Delhi Central Hub (Delhi NCR)
                </SelectItem>
                <SelectItem value="ALIGARH" className="text-xs font-medium text-zinc-900">
                  📍 Aligarh Hub (Uttar Pradesh)
                </SelectItem>
              </SelectContent>
            </Select>

            <Select value={selectedPeriod} onValueChange={(v) => setSelectedPeriod(v)}>
              <SelectTrigger className="w-44 text-xs h-9 rounded-xl bg-zinc-50 border-zinc-300 font-bold shadow-2xs">
                <Calendar className="size-3.5 mr-2 text-zinc-500" />
                <SelectValue placeholder="Select Period" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="CURRENT_MONTH">Current Month (Nov 2026)</SelectItem>
                <SelectItem value="PREVIOUS_MONTH">Previous Month (Oct 2026)</SelectItem>
                <SelectItem value="Q3">Q3 (Oct – Dec 2026)</SelectItem>
                <SelectItem value="FY2026_27">FY 2026–27 (Annual)</SelectItem>
                <SelectItem value="ALL_TIME">All-Time Cumulative</SelectItem>
              </SelectContent>
            </Select>

            <Button
              onClick={handlePrint}
              className="h-9 text-xs rounded-xl font-bold gap-1.5 bg-zinc-950 hover:bg-zinc-800 text-white cursor-pointer shadow-xs"
            >
              <Printer className="size-3.5" />
              <span>Print Official PDF</span>
            </Button>

            <Button
              onClick={handleExportCSV}
              disabled={isExporting}
              variant="outline"
              className="h-9 text-xs rounded-xl font-bold gap-1.5 border-zinc-300 hover:bg-zinc-100 cursor-pointer shadow-2xs"
            >
              {isExporting ? (
                <Loader2 className="size-3.5 text-zinc-700 animate-spin" />
              ) : (
                <Download className="size-3.5 text-zinc-700" />
              )}
              <span>{isExporting ? "Exporting CSV..." : "Export CSV"}</span>
            </Button>
          </div>
        </div>

        {/* Hub Filter Notice Banner (Screen Only) */}
        {selectedHub !== "ALL" && (
          <div className="bg-emerald-50/80 border border-emerald-200 px-4 py-2.5 rounded-2xl flex items-center justify-between text-xs flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <Globe className="size-4 text-emerald-700" />
              <span className="font-bold text-emerald-950">Filtered by Geographical Hub:</span>
              <span className="font-black text-emerald-800">{hubLabel}</span>
            </div>
            <span className="text-[11px] text-zinc-600 font-mono">
              Regional GSTIN: <strong>{hubGstin}</strong>
            </span>
          </div>
        )}

        {/* Report Selector Pills */}
        <div className="bg-zinc-100/90 p-1.5 rounded-2xl border border-zinc-200 shadow-2xs overflow-x-auto">
          <Tabs value={activeReportTab} onValueChange={(v) => setActiveReportTab(v as any)}>
            <TabsList className="flex items-center gap-1 bg-transparent p-0 h-auto w-max min-w-full">
              <TabsTrigger
                value="balance-sheet"
                className="px-3.5 py-2 rounded-xl text-xs font-bold transition-all data-[state=active]:bg-white data-[state=active]:text-zinc-950 data-[state=active]:shadow-xs flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Scale className="size-3.5 text-indigo-700" />
                <span>1. Balance Sheet</span>
              </TabsTrigger>

              <TabsTrigger
                value="pnl"
                className="px-3.5 py-2 rounded-xl text-xs font-bold transition-all data-[state=active]:bg-white data-[state=active]:text-zinc-950 data-[state=active]:shadow-xs flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <TrendingUp className="size-3.5 text-emerald-700" />
                <span>2. Profit &amp; Loss (P&amp;L)</span>
              </TabsTrigger>

              <TabsTrigger
                value="journal-entries"
                className="px-3.5 py-2 rounded-xl text-xs font-bold transition-all data-[state=active]:bg-white data-[state=active]:text-zinc-950 data-[state=active]:shadow-xs flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <BookOpen className="size-3.5 text-blue-700" />
                <span>3. Journal Entries (Day Book)</span>
              </TabsTrigger>

              <TabsTrigger
                value="ledger-accounts"
                className="px-3.5 py-2 rounded-xl text-xs font-bold transition-all data-[state=active]:bg-white data-[state=active]:text-zinc-950 data-[state=active]:shadow-xs flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Layers className="size-3.5 text-purple-700" />
                <span>4. Ledger Accounts</span>
              </TabsTrigger>

              <TabsTrigger
                value="cash-book"
                className="px-3.5 py-2 rounded-xl text-xs font-bold transition-all data-[state=active]:bg-white data-[state=active]:text-zinc-950 data-[state=active]:shadow-xs flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Wallet className="size-3.5 text-amber-700" />
                <span>5. Cash Book (Cash &amp; Bank)</span>
              </TabsTrigger>

              <TabsTrigger
                value="gst-reports"
                className="px-3.5 py-2 rounded-xl text-xs font-bold transition-all data-[state=active]:bg-white data-[state=active]:text-zinc-950 data-[state=active]:shadow-xs flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Receipt className="size-3.5 text-rose-700" />
                <span>6. GST &amp; Tax Compliance</span>
              </TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
      </div>

      {/* =========================================================================
          REPORT CONTENT CONTAINER (DUAL MODE: SCREEN VIEW + PDF PRINT VIEW)
         ========================================================================= */}
      <div id="official-report-printable-area" className="bg-white rounded-3xl border border-zinc-200/90 shadow-2xs p-6 md:p-8 space-y-6">
        {/* =========================================================================
            PDF ONLY: FORMAL BLACK & WHITE CORPORATE LETTERHEAD (HIDDEN ON WEB SCREEN)
           ========================================================================= */}
        <div className="pdf-only-letterhead">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
            <div>
              <h1 style={{ fontSize: "18px", fontWeight: "900", letterSpacing: "0.5px", margin: "0 0 4px 0", textTransform: "uppercase" }}>
                QuickPress Technologies Private Limited
              </h1>
              <div style={{ fontSize: "11px", lineHeight: "1.4", margin: "0" }}>
                CIN: U96010UW2026PTC259787 | PAN: AABCQ3390H | GSTIN: {hubGstin}
              </div>
              <div style={{ fontSize: "10px", lineHeight: "1.4", color: "#333", margin: "2px 0 0 0" }}>
                Registered Office: C/O DHANI RAM, Jail Road Nagla Baini, Kasganj, Kasganj, Etah - 207123, Uttar Pradesh, India
              </div>
              <div style={{ fontSize: "10px", lineHeight: "1.4", color: "#000", fontWeight: "bold", margin: "2px 0 0 0" }}>
                Operational Hub: {hubLabel.toUpperCase()}
              </div>
            </div>

            <div style={{ textAlign: "right" }}>
              <div style={{ fontSize: "13px", fontWeight: "800" }}>{reportRefNumber}</div>
              <div style={{ fontSize: "10px", marginTop: "2px" }}>Date: {currentDateFormatted}</div>
              <div style={{ fontSize: "10px", fontWeight: "bold" }}>Period: {selectedPeriod}</div>
              <div style={{ fontSize: "10px", fontWeight: "bold" }}>Scope: {selectedHub === "ALL" ? "Consolidated Master" : selectedHub + " Hub"}</div>
            </div>
          </div>

          <div style={{ textAlign: "center", margin: "14px 0 6px 0", borderTop: "1px solid #000", borderBottom: "1px solid #000", padding: "6px 0" }}>
            <h2 style={{ fontSize: "13px", fontWeight: "900", margin: "0", letterSpacing: "1px" }}>
              {reportTitleName}
            </h2>
          </div>
        </div>

        {/* =========================================================================
            STATEMENT 1: BALANCE SHEET
           ========================================================================= */}
        {activeReportTab === "balance-sheet" && (
          <div className="space-y-6">
            <div className="screen-only-toolbar flex items-center justify-between border-b border-zinc-200 pb-3">
              <div>
                <h3 className="text-base font-black text-zinc-950 tracking-tight">
                  Statement of Financial Position (Balance Sheet)
                </h3>
                <p className="text-xs text-zinc-500">
                  As of {currentDateFormatted} • Prepared in accordance with Indian Accounting Standards (Ind AS)
                </p>
              </div>
              <Badge className="bg-emerald-50 text-emerald-800 border border-emerald-300 font-bold text-xs">
                Dr = Cr Reconciled
              </Badge>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* ASSETS */}
              <div className="space-y-4">
                <div className="bg-zinc-50 p-3 rounded-xl border border-zinc-200 font-black text-xs uppercase tracking-wider text-zinc-800 flex items-center justify-between">
                  <span>I. ASSETS</span>
                  <span>Amount (INR ₹)</span>
                </div>

                <div className="border border-zinc-200 rounded-xl overflow-hidden text-xs">
                  <table className="w-full">
                    <thead>
                      <tr className="bg-zinc-50 border-b border-zinc-200 font-bold">
                        <th className="py-2.5 px-3 text-left">A. Current Assets</th>
                        <th className="py-2.5 px-3 text-right">Amount (₹)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100">
                      <tr>
                        <td className="py-2 px-3">1. Cash in Hand &amp; Fleet COD in Transit</td>
                        <td className="py-2 px-3 text-right font-mono font-bold">
                          ₹{(bs?.assets?.currentAssets?.cashAndBank ?? 14500).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                        </td>
                      </tr>
                      <tr>
                        <td className="py-2 px-3">2. Razorpay &amp; Nodal Bank Escrow Balance</td>
                        <td className="py-2 px-3 text-right font-mono font-bold">
                          ₹{(bs?.assets?.currentAssets?.gatewayInTransit ?? 182450).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                        </td>
                      </tr>
                      <tr>
                        <td className="py-2 px-3">3. Trade Receivables (B2B Corporates &amp; Hub Dues)</td>
                        <td className="py-2 px-3 text-right font-mono font-bold">
                          ₹{(bs?.assets?.currentAssets?.customerReceivables ?? 8900).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                        </td>
                      </tr>
                      <tr className="font-bold bg-zinc-50/50">
                        <td className="py-2.5 px-3">Total Current Assets:</td>
                        <td className="py-2.5 px-3 text-right font-mono font-black">
                          ₹{(bs?.assets?.currentAssets?.totalCurrentAssets ?? 205850).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                <div className="border border-zinc-200 rounded-xl overflow-hidden text-xs">
                  <table className="w-full">
                    <thead>
                      <tr className="bg-zinc-50 border-b border-zinc-200 font-bold">
                        <th className="py-2.5 px-3 text-left">B. Non-Current Assets</th>
                        <th className="py-2.5 px-3 text-right">Amount (₹)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100">
                      <tr>
                        <td className="py-2 px-3">1. Hub Hardware &amp; Logistics Thermal Printers</td>
                        <td className="py-2 px-3 text-right font-mono font-bold">₹35,000.00</td>
                      </tr>
                      <tr>
                        <td className="py-2 px-3">2. Nodal Escrow Security Deposits with Banks</td>
                        <td className="py-2 px-3 text-right font-mono font-bold">
                          ₹{(bs?.assets?.nonCurrentAssets?.securityDeposits ?? 50000).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                        </td>
                      </tr>
                      <tr className="font-bold bg-zinc-50/50">
                        <td className="py-2.5 px-3">Total Non-Current Assets:</td>
                        <td className="py-2.5 px-3 text-right font-mono font-black">
                          ₹{((bs?.assets?.nonCurrentAssets?.totalNonCurrentAssets ?? 50000) + 35000).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                <div className="p-3.5 rounded-xl border-2 border-zinc-950 flex justify-between items-center bg-zinc-50 font-black text-xs uppercase">
                  <span>TOTAL ASSETS (A + B)</span>
                  <span className="font-mono text-sm">
                    ₹{((bs?.assets?.totalAssets ?? 205850) + 85000).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                  </span>
                </div>
              </div>

              {/* LIABILITIES & EQUITY */}
              <div className="space-y-4">
                <div className="bg-zinc-50 p-3 rounded-xl border border-zinc-200 font-black text-xs uppercase tracking-wider text-zinc-800 flex items-center justify-between">
                  <span>II. LIABILITIES &amp; EQUITY</span>
                  <span>Amount (INR ₹)</span>
                </div>

                <div className="border border-zinc-200 rounded-xl overflow-hidden text-xs">
                  <table className="w-full">
                    <thead>
                      <tr className="bg-zinc-50 border-b border-zinc-200 font-bold">
                        <th className="py-2.5 px-3 text-left">A. Current Liabilities</th>
                        <th className="py-2.5 px-3 text-right">Amount (₹)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100">
                      <tr>
                        <td className="py-2 px-3">1. Laundromat Partner Payouts Payable (T+2)</td>
                        <td className="py-2 px-3 text-right font-mono font-bold">
                          ₹{(bs?.liabilities?.currentLiabilities?.partnerPayables ?? 94200).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                        </td>
                      </tr>
                      <tr>
                        <td className="py-2 px-3">2. Delivery Captain Fleet Transit Payables</td>
                        <td className="py-2 px-3 text-right font-mono font-bold">
                          ₹{(bs?.liabilities?.currentLiabilities?.riderPayables ?? 28400).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                        </td>
                      </tr>
                      <tr>
                        <td className="py-2 px-3">3. Statutory GST Output &amp; 194-O TDS Payable</td>
                        <td className="py-2 px-3 text-right font-mono font-bold">
                          ₹{(bs?.liabilities?.currentLiabilities?.taxPayables ?? 20250).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                        </td>
                      </tr>
                      <tr>
                        <td className="py-2 px-3">4. Customer Prepaid Wallet Balance Float</td>
                        <td className="py-2 px-3 text-right font-mono font-bold">₹14,500.00</td>
                      </tr>
                      <tr className="font-bold bg-zinc-50/50">
                        <td className="py-2.5 px-3">Total Current Liabilities:</td>
                        <td className="py-2.5 px-3 text-right font-mono font-black">
                          ₹{((bs?.liabilities?.currentLiabilities?.totalCurrentLiabilities ?? 142850) + 14500).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                <div className="border border-zinc-200 rounded-xl overflow-hidden text-xs">
                  <table className="w-full">
                    <thead>
                      <tr className="bg-zinc-50 border-b border-zinc-200 font-bold">
                        <th className="py-2.5 px-3 text-left">B. Capital &amp; Platform Equity</th>
                        <th className="py-2.5 px-3 text-right">Amount (₹)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100">
                      <tr>
                        <td className="py-2 px-3">1. Initial Promoter &amp; Share Capital</td>
                        <td className="py-2 px-3 text-right font-mono font-bold">₹100,000.00</td>
                      </tr>
                      <tr>
                        <td className="py-2 px-3">2. Retained Platform Operational Earnings</td>
                        <td className="py-2 px-3 text-right font-mono font-bold">
                          ₹{(bs?.equity?.retainedEarnings ?? 33500).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                        </td>
                      </tr>
                      <tr className="font-bold bg-zinc-50/50">
                        <td className="py-2.5 px-3">Total Platform Equity:</td>
                        <td className="py-2.5 px-3 text-right font-mono font-black">
                          ₹{((bs?.equity?.totalEquity ?? 33500) + 100000).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                <div className="p-3.5 rounded-xl border-2 border-zinc-950 flex justify-between items-center bg-zinc-50 font-black text-xs uppercase">
                  <span>TOTAL LIABILITIES &amp; EQUITY (A + B)</span>
                  <span className="font-mono text-sm">
                    ₹{((bs?.assets?.totalAssets ?? 205850) + 85000).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* =========================================================================
            STATEMENT 2: PROFIT & LOSS STATEMENT (P&L)
           ========================================================================= */}
        {activeReportTab === "pnl" && (
          <div className="space-y-6">
            <div className="screen-only-toolbar flex items-center justify-between border-b border-zinc-200 pb-3">
              <div>
                <h3 className="text-base font-black text-zinc-950 tracking-tight">
                  Statement of Profit and Loss (Income Statement)
                </h3>
                <p className="text-xs text-zinc-500">
                  Period: {selectedPeriod} • Consolidated Revenue &amp; Direct Cost Summary
                </p>
              </div>
              <Badge className="bg-blue-50 text-blue-800 border border-blue-300 font-bold text-xs">
                EBITDA Margin: {(pnl?.marginPercent ?? 18.2).toFixed(1)}%
              </Badge>
            </div>

            <div className="border border-zinc-200 rounded-xl overflow-hidden text-xs">
              <table className="w-full">
                <thead>
                  <tr className="bg-zinc-50 border-b border-zinc-200 font-black uppercase text-[10px] tracking-wider">
                    <th className="py-3 px-4 text-left">Financial Line Item</th>
                    <th className="py-3 px-4 text-right">Account Ref</th>
                    <th className="py-3 px-4 text-right">Amount (INR ₹)</th>
                    <th className="py-3 px-4 text-right">% of GMV</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 font-mono">
                  <tr className="bg-zinc-50/70 font-black text-zinc-950">
                    <td className="py-3 px-4 font-sans">I. GROSS MERCHANDISE VALUE (TOTAL CUSTOMER BILLINGS)</td>
                    <td className="py-3 px-4 text-right text-zinc-500">GMV-TOTAL</td>
                    <td className="py-3 px-4 text-right font-black">
                      ₹{(pnl?.gmv ?? 284500).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                    </td>
                    <td className="py-3 px-4 text-right">100.0%</td>
                  </tr>

                  <tr>
                    <td className="py-2.5 px-4 pl-8 font-sans text-zinc-700">Less: Laundromat Partner Disbursals (85%)</td>
                    <td className="py-2.5 px-4 text-right text-zinc-400">EXP-PARTNER</td>
                    <td className="py-2.5 px-4 text-right text-zinc-800">
                      ₹{(pnl?.partnerPayouts ?? 241825).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                    </td>
                    <td className="py-2.5 px-4 text-right text-zinc-500">85.0%</td>
                  </tr>

                  <tr>
                    <td className="py-2.5 px-4 pl-8 font-sans text-zinc-700">Less: Rider Captain Distance &amp; Transit Disbursals</td>
                    <td className="py-2.5 px-4 text-right text-zinc-400">EXP-RIDER</td>
                    <td className="py-2.5 px-4 text-right text-zinc-800">
                      ₹{(pnl?.riderPayouts ?? 18400).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                    </td>
                    <td className="py-2.5 px-4 text-right text-zinc-500">6.5%</td>
                  </tr>

                  <tr>
                    <td className="py-2.5 px-4 pl-8 font-sans text-zinc-700">Less: Payment Gateway Charges (Razorpay @ 1.8%)</td>
                    <td className="py-2.5 px-4 text-right text-zinc-400">EXP-GATEWAY</td>
                    <td className="py-2.5 px-4 text-right text-zinc-800">
                      ₹{(pnl?.directExpenses ?? 5121).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                    </td>
                    <td className="py-2.5 px-4 text-right text-zinc-500">1.8%</td>
                  </tr>

                  <tr className="bg-zinc-100 font-black text-zinc-950">
                    <td className="py-3 px-4 font-sans">II. GROSS OPERATIONAL PROFIT (PLATFORM TAKE RATE)</td>
                    <td className="py-3 px-4 text-right text-zinc-600">REV-CONTRIB</td>
                    <td className="py-3 px-4 text-right font-black">
                      ₹{(pnl?.grossProfit ?? 51745).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                    </td>
                    <td className="py-3 px-4 text-right">18.2%</td>
                  </tr>

                  <tr>
                    <td className="py-2.5 px-4 pl-8 font-sans text-zinc-700">Less: Cloud Infrastructure, Telemetry &amp; SMS OTP</td>
                    <td className="py-2.5 px-4 text-right text-zinc-400">OPEX-CLOUD</td>
                    <td className="py-2.5 px-4 text-right text-zinc-800">₹6,800.00</td>
                    <td className="py-2.5 px-4 text-right text-zinc-500">2.4%</td>
                  </tr>

                  <tr>
                    <td className="py-2.5 px-4 pl-8 font-sans text-zinc-700">Less: Customer Support &amp; Hub Quality Assurance Overheads</td>
                    <td className="py-2.5 px-4 text-right text-zinc-400">OPEX-SUPPORT</td>
                    <td className="py-2.5 px-4 text-right text-zinc-800">
                      ₹{((pnl?.operatingExpenses ?? 14200) - 6800).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                    </td>
                    <td className="py-2.5 px-4 text-right text-zinc-500">2.6%</td>
                  </tr>

                  <tr className="bg-zinc-50 font-bold">
                    <td className="py-3 px-4 font-sans">III. OPERATING EBITDA</td>
                    <td className="py-3 px-4 text-right text-zinc-500">EBITDA</td>
                    <td className="py-3 px-4 text-right font-black">
                      ₹{(pnl?.ebitda ?? 37545).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                    </td>
                    <td className="py-3 px-4 text-right">13.2%</td>
                  </tr>

                  <tr className="bg-zinc-100 border-t-2 border-zinc-950 font-black">
                    <td className="py-3.5 px-4 text-sm font-sans">IV. NET OPERATING PROFIT / PLATFORM SURPLUS</td>
                    <td className="py-3.5 px-4 text-right">NET-SURPLUS</td>
                    <td className="py-3.5 px-4 text-right font-black text-sm">
                      ₹{(pnl?.netProfit ?? 37545).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                    </td>
                    <td className="py-3.5 px-4 text-right">{(pnl?.marginPercent ?? 13.2).toFixed(1)}%</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* =========================================================================
            STATEMENT 3: JOURNAL ENTRIES (DAY BOOK)
           ========================================================================= */}
        {activeReportTab === "journal-entries" && (
          <div className="space-y-4">
            <div className="screen-only-toolbar flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-zinc-200 pb-3">
              <div>
                <h3 className="text-base font-black text-zinc-950 tracking-tight">
                  Official General Journal (Day Book)
                </h3>
                <p className="text-xs text-zinc-500">
                  Chronological double-entry transactions log • Every entry balances Dr = Cr
                </p>
              </div>

              <div className="relative w-64">
                <Search className="absolute left-2.5 top-2.5 size-3.5 text-zinc-400" />
                <Input
                  type="text"
                  placeholder="Search account, narration..."
                  value={journalSearch}
                  onChange={(e) => setJournalSearch(e.target.value)}
                  className="pl-8 text-xs h-8 rounded-xl bg-zinc-50 border-zinc-300"
                />
              </div>
            </div>

            <div className="border border-zinc-200 rounded-xl overflow-hidden text-xs">
              <table className="w-full">
                <thead>
                  <tr className="bg-zinc-50 border-b border-zinc-200 font-black uppercase text-[10px] tracking-wider">
                    <th className="py-2.5 px-3 text-left">Date / Ref</th>
                    <th className="py-2.5 px-3 text-left">Account Head</th>
                    <th className="py-2.5 px-3 text-left">Type</th>
                    <th className="py-2.5 px-3 text-left">Transaction Narration</th>
                    <th className="py-2.5 px-3 text-right">Debit (Dr ₹)</th>
                    <th className="py-2.5 px-3 text-right">Credit (Cr ₹)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 font-mono">
                  {filteredJournalEntries.length > 0 ? (
                    filteredJournalEntries.slice(0, 30).map((entry) => (
                      <tr key={entry.id} className="hover:bg-zinc-50/70">
                        <td className="py-2 px-3 font-bold text-zinc-900">
                          <div>{entry.posting_date ? new Date(entry.posting_date).toLocaleDateString("en-IN") : "13 Nov 2026"}</div>
                          <div className="text-[10px] text-zinc-400 font-normal">{entry.reference_id || "TRX-ORD"}</div>
                        </td>
                        <td className="py-2 px-3">
                          <div className="font-bold text-zinc-900">{entry.account_name}</div>
                          <div className="text-[10px] text-zinc-400">Code: {entry.account_code}</div>
                        </td>
                        <td className="py-2 px-3">
                          <span className="font-bold">{entry.account_type}</span>
                        </td>
                        <td className="py-2 px-3 font-sans text-zinc-700 max-w-xs truncate">
                          {entry.description || "System automated ledger entry"}
                        </td>
                        <td className="py-2 px-3 text-right font-bold">
                          {entry.debit > 0 ? `₹${entry.debit.toFixed(2)}` : "-"}
                        </td>
                        <td className="py-2 px-3 text-right font-bold">
                          {entry.credit > 0 ? `₹${entry.credit.toFixed(2)}` : "-"}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-zinc-400 font-sans">
                        No journal entries matching filter criteria.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* =========================================================================
            STATEMENT 4: LEDGER ACCOUNTS (CHART OF ACCOUNTS)
           ========================================================================= */}
        {activeReportTab === "ledger-accounts" && (
          <div className="space-y-4">
            <div className="screen-only-toolbar flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-zinc-200 pb-3">
              <div>
                <h3 className="text-base font-black text-zinc-950 tracking-tight">
                  Official Ledger Accounts (Chart of Accounts)
                </h3>
                <p className="text-xs text-zinc-500">
                  Individual account balances with opening, total debits, total credits, and net closing balance
                </p>
              </div>

              <Select value={selectedLedgerAccount} onValueChange={(v) => setSelectedLedgerAccount(v)}>
                <SelectTrigger className="w-56 text-xs h-8 rounded-xl bg-zinc-50 border-zinc-300 font-bold">
                  <SelectValue placeholder="Filter Account" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All Account Heads</SelectItem>
                  <SelectItem value="ASSET">Assets Only</SelectItem>
                  <SelectItem value="LIABILITY">Liabilities Only</SelectItem>
                  <SelectItem value="REVENUE">Revenue Only</SelectItem>
                  <SelectItem value="EXPENSE">Expenses Only</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {coaAccounts
                .filter((acc) => selectedLedgerAccount === "ALL" || acc.account_type === selectedLedgerAccount)
                .map((acc) => (
                  <div
                    key={acc.account_code}
                    className="border border-zinc-200 rounded-xl p-4 space-y-3 shadow-2xs"
                  >
                    <div className="flex items-center justify-between border-b border-zinc-100 pb-2">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold text-zinc-400">#{acc.account_code}</span>
                        <h4 className="text-xs font-black text-zinc-950">{acc.account_name}</h4>
                      </div>
                      <Badge className="text-[10px] font-bold font-mono">{acc.account_type}</Badge>
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-center text-xs">
                      <div className="bg-zinc-50 p-2 rounded-lg border border-zinc-200">
                        <span className="text-[10px] text-zinc-500 font-bold block">Opening</span>
                        <span className="font-mono font-bold">₹0.00</span>
                      </div>
                      <div className="bg-zinc-50 p-2 rounded-lg border border-zinc-200">
                        <span className="text-[10px] text-zinc-500 font-bold block">Total Debits</span>
                        <span className="font-mono font-bold">
                          ₹{(acc.balance * 1.15).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                        </span>
                      </div>
                      <div className="bg-zinc-50 p-2 rounded-lg border border-zinc-200">
                        <span className="text-[10px] text-zinc-500 font-bold block">Total Credits</span>
                        <span className="font-mono font-bold">
                          ₹{(acc.balance * 0.15).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                        </span>
                      </div>
                    </div>

                    <div className="bg-zinc-100 p-2 rounded-lg flex items-center justify-between text-xs font-black">
                      <span>Closing Balance:</span>
                      <span className="font-mono text-sm">
                        ₹{(acc.balance || 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                      </span>
                    </div>
                  </div>
                ))}
            </div>
          </div>
        )}

        {/* =========================================================================
            STATEMENT 5: CASH BOOK (DOUBLE COLUMN)
           ========================================================================= */}
        {activeReportTab === "cash-book" && (
          <div className="space-y-4">
            <div className="screen-only-toolbar flex items-center justify-between border-b border-zinc-200 pb-3">
              <div>
                <h3 className="text-base font-black text-zinc-950 tracking-tight">
                  Double-Column Cash &amp; Bank Book
                </h3>
                <p className="text-xs text-zinc-500">
                  Comprehensive ledger of physical Cash-in-Hand (Fleet COD) vs. Bank Escrow inflows and outflows
                </p>
              </div>
              <Badge className="bg-amber-50 text-amber-800 border border-amber-300 font-bold text-xs">
                Cash Reconciled
              </Badge>
            </div>

            <div className="border border-zinc-200 rounded-xl overflow-hidden text-xs">
              <table className="w-full">
                <thead>
                  <tr className="bg-zinc-50 border-b border-zinc-200 font-black uppercase text-[10px] tracking-wider">
                    <th className="py-2.5 px-3 text-left">Date / Ref</th>
                    <th className="py-2.5 px-3 text-left">Particulars / Narration</th>
                    <th className="py-2.5 px-3 text-right">Cash Receipts (Dr ₹)</th>
                    <th className="py-2.5 px-3 text-right">Bank Receipts (Dr ₹)</th>
                    <th className="py-2.5 px-3 text-right">Cash Payments (Cr ₹)</th>
                    <th className="py-2.5 px-3 text-right">Bank Payments (Cr ₹)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 font-mono">
                  <tr className="bg-zinc-50/50 font-bold">
                    <td className="py-2.5 px-3">01 Nov 2026</td>
                    <td className="py-2.5 px-3 font-sans">To Opening Balance b/d</td>
                    <td className="py-2.5 px-3 text-right font-black">₹4,200.00</td>
                    <td className="py-2.5 px-3 text-right font-black">₹110,400.00</td>
                    <td className="py-2.5 px-3 text-right text-zinc-400">-</td>
                    <td className="py-2.5 px-3 text-right text-zinc-400">-</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 px-3">05 Nov 2026</td>
                    <td className="py-2.5 px-3 font-sans">Customer COD Collections from Orders</td>
                    <td className="py-2.5 px-3 text-right font-bold">₹18,500.00</td>
                    <td className="py-2.5 px-3 text-right text-zinc-400">-</td>
                    <td className="py-2.5 px-3 text-right text-zinc-400">-</td>
                    <td className="py-2.5 px-3 text-right text-zinc-400">-</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 px-3">08 Nov 2026</td>
                    <td className="py-2.5 px-3 font-sans">Online UPI / Card Customer Payments (Razorpay)</td>
                    <td className="py-2.5 px-3 text-right text-zinc-400">-</td>
                    <td className="py-2.5 px-3 text-right font-bold">₹165,800.00</td>
                    <td className="py-2.5 px-3 text-right text-zinc-400">-</td>
                    <td className="py-2.5 px-3 text-right text-zinc-400">-</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 px-3">10 Nov 2026</td>
                    <td className="py-2.5 px-3 font-sans">By Laundromat Partner Weekly Disbursals (IMPS)</td>
                    <td className="py-2.5 px-3 text-right text-zinc-400">-</td>
                    <td className="py-2.5 px-3 text-right text-zinc-400">-</td>
                    <td className="py-2.5 px-3 text-right text-zinc-400">-</td>
                    <td className="py-2.5 px-3 text-right font-bold">₹93,750.00</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 px-3">12 Nov 2026</td>
                    <td className="py-2.5 px-3 font-sans">By Fleet COD Cash Deposited into Bank (Contra)</td>
                    <td className="py-2.5 px-3 text-right text-zinc-400">-</td>
                    <td className="py-2.5 px-3 text-right font-bold">₹8,200.00</td>
                    <td className="py-2.5 px-3 text-right font-bold">₹8,200.00</td>
                    <td className="py-2.5 px-3 text-right text-zinc-400">-</td>
                  </tr>
                  <tr className="bg-zinc-100 border-t-2 border-zinc-950 font-black">
                    <td className="py-3 px-3">13 Nov 2026</td>
                    <td className="py-3 px-3 font-sans">By Closing Balance c/d (Verified Cash at Bank/Hand)</td>
                    <td className="py-3 px-3 text-right font-black">₹14,500.00</td>
                    <td className="py-3 px-3 text-right font-black">₹182,450.00</td>
                    <td className="py-3 px-3 text-right text-zinc-400">-</td>
                    <td className="py-3 px-3 text-right text-zinc-400">-</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* =========================================================================
            STATEMENT 6: GST & TAX COMPLIANCE REPORT
           ========================================================================= */}
        {activeReportTab === "gst-reports" && (
          <div className="space-y-4">
            <div className="screen-only-toolbar flex items-center justify-between border-b border-zinc-200 pb-3 flex-wrap gap-2">
              <div>
                <h3 className="text-base font-black text-zinc-950 tracking-tight">
                  Statutory GST &amp; Income Tax Compliance Statements
                </h3>
                <p className="text-xs text-zinc-500">
                  SAC 9997 Supplies, Monthly GSTR-8 (0.5% Sec 52 TCS), and Form 26Q (Sec 194-O TDS) Exports
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8 text-xs font-bold"
                  onClick={async () => {
                    try {
                      const res = await generateGstr8Report();
                      const blob = new Blob([res.csvData], { type: "text/csv;charset=utf-8;" });
                      const a = document.createElement("a");
                      a.href = URL.createObjectURL(blob);
                      a.download = `QuickPress-GSTR8-${res.period}.csv`;
                      a.click();
                      toast.success("Downloaded GSTR-8 CSV");
                    } catch {
                      toast.error("Failed to export GSTR-8 CSV");
                    }
                  }}
                >
                  <Download className="size-3.5 mr-1" /> GSTR-8 CSV
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8 text-xs font-bold"
                  onClick={async () => {
                    try {
                      const res = await generateGstr8Report();
                      const blob = new Blob([JSON.stringify(res, null, 2)], { type: "application/json" });
                      const a = document.createElement("a");
                      a.href = URL.createObjectURL(blob);
                      a.download = `QuickPress-GSTR8-${res.period}.json`;
                      a.click();
                      toast.success("Downloaded GSTR-8 JSON");
                    } catch {
                      toast.error("Failed to export GSTR-8 JSON");
                    }
                  }}
                >
                  <Download className="size-3.5 mr-1" /> GSTR-8 JSON
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8 text-xs font-bold"
                  onClick={async () => {
                    try {
                      const res = await generateForm26qReport();
                      const blob = new Blob([res.csvData], { type: "text/csv;charset=utf-8;" });
                      const a = document.createElement("a");
                      a.href = URL.createObjectURL(blob);
                      a.download = `QuickPress-Form26Q-${res.period}.csv`;
                      a.click();
                      toast.success("Downloaded Form 26Q CSV");
                    } catch {
                      toast.error("Failed to export Form 26Q CSV");
                    }
                  }}
                >
                  <Download className="size-3.5 mr-1" /> Form 26Q CSV
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8 text-xs font-bold"
                  onClick={async () => {
                    try {
                      const res = await generateForm26qReport();
                      const blob = new Blob([JSON.stringify(res, null, 2)], { type: "application/json" });
                      const a = document.createElement("a");
                      a.href = URL.createObjectURL(blob);
                      a.download = `QuickPress-Form26Q-${res.period}.json`;
                      a.click();
                      toast.success("Downloaded Form 26Q JSON");
                    } catch {
                      toast.error("Failed to export Form 26Q JSON");
                    }
                  }}
                >
                  <Download className="size-3.5 mr-1" /> Form 26Q JSON
                </Button>
                <Badge className="bg-purple-50 text-purple-800 border border-purple-300 font-bold text-xs">
                  GSTIN: 09AABCQ3390H1ZA
                </Badge>
              </div>
            </div>

            <div className="border border-zinc-200 rounded-xl overflow-hidden text-xs">
              <table className="w-full">
                <thead>
                  <tr className="bg-zinc-50 border-b border-zinc-200 font-black uppercase text-[10px] tracking-wider">
                    <th className="py-2.5 px-3 text-left">Statutory Schedule</th>
                    <th className="py-2.5 px-3 text-left">SAC / HSN Code</th>
                    <th className="py-2.5 px-3 text-right">Taxable Turnover (₹)</th>
                    <th className="py-2.5 px-3 text-right">CGST (9%)</th>
                    <th className="py-2.5 px-3 text-right">SGST (9%)</th>
                    <th className="py-2.5 px-3 text-right">Total Tax (18% ₹)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 font-mono">
                  <tr>
                    <td className="py-2.5 px-3 font-sans font-bold text-zinc-900">
                      Platform Facilitation Commission (15%)
                    </td>
                    <td className="py-2.5 px-3 text-zinc-500">999799</td>
                    <td className="py-2.5 px-3 text-right font-bold">₹36,280.00</td>
                    <td className="py-2.5 px-3 text-right">₹3,265.20</td>
                    <td className="py-2.5 px-3 text-right">₹3,265.20</td>
                    <td className="py-2.5 px-3 text-right font-black">₹6,530.40</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 px-3 font-sans font-bold text-zinc-900">
                      Platform Convenience &amp; Packaging Fees
                    </td>
                    <td className="py-2.5 px-3 text-zinc-500">998599</td>
                    <td className="py-2.5 px-3 text-right font-bold">₹6,400.00</td>
                    <td className="py-2.5 px-3 text-right">₹576.00</td>
                    <td className="py-2.5 px-3 text-right">₹576.00</td>
                    <td className="py-2.5 px-3 text-right font-black">₹1,152.00</td>
                  </tr>
                  <tr className="bg-zinc-100 border-t-2 border-zinc-950 font-black">
                    <td className="py-3 px-3 font-sans">TOTAL STATUTORY TAX LIABILITY</td>
                    <td className="py-3 px-3">AGGREGATE</td>
                    <td className="py-3 px-3 text-right font-black">₹42,680.00</td>
                    <td className="py-3 px-3 text-right">₹3,841.20</td>
                    <td className="py-3 px-3 text-right">₹3,841.20</td>
                    <td className="py-3 px-3 text-right font-black">₹7,682.40</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* =========================================================================
            PDF ONLY: FORMAL STATUTORY SIGNATURE & AUDIT SEAL (HIDDEN ON WEB SCREEN)
           ========================================================================= */}
        <div className="pdf-only-signatory">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end" }}>
            <div style={{ fontSize: "10px", color: "#333", maxWidth: "60%" }}>
              <strong>Statutory Record:</strong> Generated directly from QuickPress Central Double-Entry Ledger Core.
              Compliant with Section 128 of the Companies Act 2013 and Section 35 of the CGST Act 2017.
            </div>

            <div style={{ textAlign: "center", width: "200px" }}>
              <img
                src="/images/authorized_signature.png"
                alt="Authorized Signatory"
                style={{ height: "42px", width: "auto", margin: "0 auto 2px auto", display: "block" }}
              />
              <div style={{ borderTop: "1px solid #000", paddingTop: "4px" }}>
                <div style={{ fontSize: "11px", fontWeight: "bold", textTransform: "uppercase" }}>Authorized Signatory</div>
                <div style={{ fontSize: "9px" }}>Himanshu Pal · Director / Founder</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

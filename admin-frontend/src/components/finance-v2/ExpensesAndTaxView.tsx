import { useState } from "react";
import { useMutation, useQuery, useQueryClient, keepPreviousData } from "@tanstack/react-query";
import { Download, FileText, Navigation, Plus, Receipt, RefreshCw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  addFinanceV2Challan,
  addFinanceV2Expense,
  deleteFinanceV2Challan,
  deleteFinanceV2Expense,
  fetchFinanceV2ExpensesAndTax,
  type FinanceAreaRow,
  type FinanceV2Filters,
} from "@/api/finance-v2";
import { PageHeaderBar, PanelCard } from "@/components/layout/PagePrimitives";
import { useStaffPermissions } from "@/lib/rbac";
import { DEFAULT_FINANCE_FILTERS, FinanceGlobalFilterBar } from "./FinanceGlobalFilterBar";
import { downloadFinanceCsv, formatExactInr } from "./kpiMeta";

export function ExpensesAndTaxView() {
  const queryClient = useQueryClient();
  const { canPay } = useStaffPermissions();
  const allowPay = canPay("finance-engine");
  const [filters, setFilters] = useState<FinanceV2Filters>(DEFAULT_FINANCE_FILTERS);
  const [expForm, setExpForm] = useState({
    title: "",
    category: "OPERATIONS",
    baseAmount: "",
    gstRate: "18",
    itcEligible: true,
    city: "Kasganj",
    vendor: "",
  });
  const [challanForm, setChallanForm] = useState({
    cpin: "",
    taxPeriod: new Date().toLocaleDateString("en-IN", { month: "long", year: "numeric" }),
    paymentDate: new Date().toISOString().slice(0, 10),
    cgstPaid: "0",
    sgstPaid: "0",
    igstPaid: "0",
  });

  const dataQuery = useQuery({
    queryKey: ["finance-v2", "expenses-tax", filters],
    queryFn: () => fetchFinanceV2ExpensesAndTax(filters),
    placeholderData: keepPreviousData,
  });

  const addExpMut = useMutation({
    mutationFn: (payload: Parameters<typeof addFinanceV2Expense>[0]) => {
      if (!allowPay) {
        return Promise.reject(new Error("Requires finance-engine:payment permission"));
      }
      return addFinanceV2Expense(payload);
    },
    onSuccess: () => {
      toast.success("Operating expense saved.");
      setExpForm({
        title: "",
        category: "OPERATIONS",
        baseAmount: "",
        gstRate: "18",
        itcEligible: true,
        city: "Kasganj",
        vendor: "",
      });
      void queryClient.invalidateQueries({ queryKey: ["finance-v2"] });
    },
    onError: (err: any) => toast.error(err?.message || "Failed to log expense"),
  });

  const delExpMut = useMutation({
    mutationFn: (id: Parameters<typeof deleteFinanceV2Expense>[0]) => {
      if (!allowPay) {
        return Promise.reject(new Error("Requires finance-engine:payment permission"));
      }
      return deleteFinanceV2Expense(id);
    },
    onSuccess: () => {
      toast.success("Expense deleted.");
      void queryClient.invalidateQueries({ queryKey: ["finance-v2"] });
    },
    onError: (err: any) => toast.error(err?.message || "Failed to delete expense"),
  });

  const addChallanMut = useMutation({
    mutationFn: (payload: Parameters<typeof addFinanceV2Challan>[0]) => {
      if (!allowPay) {
        return Promise.reject(new Error("Requires finance-engine:payment permission"));
      }
      return addFinanceV2Challan(payload);
    },
    onSuccess: () => {
      toast.success("GST challan payment recorded.");
      setChallanForm((prev) => ({
        ...prev,
        cpin: "",
        cgstPaid: "0",
        sgstPaid: "0",
        igstPaid: "0",
      }));
      void queryClient.invalidateQueries({ queryKey: ["finance-v2"] });
    },
    onError: (err: any) => toast.error(err?.message || "Failed to record challan"),
  });

  const delChallanMut = useMutation({
    mutationFn: (id: Parameters<typeof deleteFinanceV2Challan>[0]) => {
      if (!allowPay) {
        return Promise.reject(new Error("Requires finance-engine:payment permission"));
      }
      return deleteFinanceV2Challan(id);
    },
    onSuccess: () => {
      toast.success("Challan removed.");
      void queryClient.invalidateQueries({ queryKey: ["finance-v2"] });
    },
    onError: (err: any) => toast.error(err?.message || "Failed to remove challan"),
  });

  const d = dataQuery.data;
  const tax = d?.taxKpi || {};
  const expenses: any[] = d?.expenses || [];
  const challans: any[] = d?.challans || [];
  const areaWise: FinanceAreaRow[] = d?.areaWise || [];

  const qpOutputGst =
    Number(tax.quickpressServiceGst || 0) +
    Number(tax.platformGst || 0) +
    Number(tax.deliveryGst || 0) +
    Number(tax.commissionGst || 0);

  const handleExportTaxCsv = () => {
    const stamp = new Date().toISOString().slice(0, 10);
    downloadFinanceCsv(
      `QuickPress_Tax_Area_Summary_${stamp}.csv`,
      [
        "City",
        "Area",
        "Pincode",
        "Orders",
        "Customer Earned",
        "QuickPress Output+Stat Tax",
        "Partner GSTR-1 Pass-Through",
        "TCS + TDS",
        "Net Profit",
      ],
      areaWise.map((a) => [
        a.city,
        a.area,
        a.pincode,
        a.orders,
        a.customerEarned,
        a.quickpressTax,
        a.partnerTaxPassThrough,
        a.tcsTds,
        a.profit,
      ])
    );
  };

  return (
    <div className="space-y-4">
      <PageHeaderBar
        eyebrow="GST · TCS · TDS · OPEX"
        title="Operating Expenses & Tax Ledger"
        actions={
          <>
            <button
              type="button"
              onClick={() => void dataQuery.refetch()}
              className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
            >
              <RefreshCw
                className={`size-3.5 ${dataQuery.isFetching ? "animate-spin text-[#286cf0]" : ""}`}
              />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              disabled={!areaWise.length}
              onClick={handleExportTaxCsv}
              className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] disabled:opacity-40 cursor-pointer"
            >
              <Download className="size-3.5" />
              <span>Export Area Tax CSV</span>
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
        availablePartners={d?.availablePartners || []}
        availableRiders={d?.availableRiders || []}
      />

      {/* Separated 7 Statutory Tax Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
        {[
          {
            label: "QP Output GST",
            sub: "Sec 9(5) + Fees + Del + Comm",
            val: qpOutputGst,
            color: "text-[#171717]",
          },
          {
            label: "Partner GSTR-1",
            sub: "Passed to GST Reg. Stores",
            val: Number(tax.partnerPassThroughGst || 0),
            color: "text-[#717680]",
          },
          {
            label: "Sec 52 TCS + 194-O TDS",
            sub: `TCS ${formatExactInr(tax.tcs)} · TDS ${formatExactInr(tax.tds)}`,
            val: Number(tax.tcs || 0) + Number(tax.tds || 0),
            color: "text-[#171717]",
          },
          {
            label: "QP Gross Liability",
            sub: "Output GST + TCS + TDS",
            val: Number(tax.quickpressTaxLiability || 0),
            color: "text-[#171717]",
          },
          {
            label: "OPEX ITC Credit (−)",
            sub: "Input GST offset",
            val: -Number(tax.expenseItc || 0),
            color: "text-[#05ac5f]",
          },
          {
            label: "Challans Paid (−)",
            sub: "Remitted to Govt",
            val: -Number(tax.challansPaid || 0),
            color: "text-[#05ac5f]",
          },
          {
            label: "Net Statutory Payable",
            sub: "QP Liability − ITC − Challans",
            val: Number(tax.netTaxPayable || 0),
            color:
              Number(tax.netTaxPayable || 0) > 0 ? "text-[#286cf0]" : "text-[#05ac5f]",
          },
        ].map((item) => (
          <div
            key={item.label}
            className="rounded-lg border border-[#e5e5e5] bg-white p-3.5"
          >
            <p className="text-[11px] font-medium text-[#717680] truncate">{item.label}</p>
            <p className={`mt-1 text-lg font-semibold tabular-nums ${item.color}`}>
              {formatExactInr(item.val)}
            </p>
            <p className="mt-0.5 text-[10px] text-[#717680] truncate">{item.sub}</p>
          </div>
        ))}
      </div>

      {/* Area & Pincode Tax Split */}
      {areaWise.length > 0 && (
        <PanelCard
          title="Area & Pincode Statutory Tax Split"
          icon={<Navigation className="size-4" />}
          actions={
            <span className="text-xs font-medium text-[#717680]">
              {areaWise.length} localities
            </span>
          }
        >
          <div className="overflow-x-auto max-h-60 overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#fafafa] text-[#717680] font-semibold border-b border-[#e5e5e5] sticky top-0">
                <tr>
                  <th className="py-2 px-3">Area / City</th>
                  <th className="py-2 px-3">PIN</th>
                  <th className="py-2 px-3 text-right">Orders</th>
                  <th className="py-2 px-3 text-right">Cust. Earned</th>
                  <th className="py-2 px-3 text-right">QP Tax Liability</th>
                  <th className="py-2 px-3 text-right">Partner GSTR-1</th>
                  <th className="py-2 px-3 text-right">TCS + TDS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e5e5e5]/70">
                {areaWise.map((a) => (
                  <tr
                    key={`${a.city}-${a.area}-${a.pincode}`}
                    onClick={() =>
                      setFilters({
                        ...filters,
                        city: a.city,
                        area: a.area,
                        pincode: a.pincode,
                      })
                    }
                    className="hover:bg-[#fafafa] cursor-pointer"
                  >
                    <td className="py-2 px-3 font-medium text-[#171717]">
                      {a.area}{" "}
                      <span className="text-[11px] font-normal text-[#717680]">({a.city})</span>
                    </td>
                    <td className="py-2 px-3 font-mono text-[#717680]">{a.pincode}</td>
                    <td className="py-2 px-3 text-right tabular-nums text-[#717680]">
                      {a.orders}
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums font-medium text-[#171717]">
                      {formatExactInr(a.customerEarned)}
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums font-semibold text-[#171717]">
                      {formatExactInr(a.quickpressTax)}
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums text-[#717680]">
                      {formatExactInr(a.partnerTaxPassThrough)}
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums text-[#717680]">
                      {formatExactInr(a.tcsTds)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </PanelCard>
      )}

      {/* Operating Expenses + Challan Payments */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <PanelCard
          title={`Operating Expenses (${formatExactInr(d?.totalExpenses)})`}
          icon={<FileText className="size-4" />}
          actions={
            !allowPay ? (
              <span className="text-[11px] font-medium text-amber-700">Read-Only</span>
            ) : undefined
          }
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pb-4 border-b border-[#e5e5e5]">
            <input
              placeholder="Expense Title (e.g. Cloud / Meta Ads)"
              value={expForm.title}
              disabled={!allowPay}
              onChange={(e) => setExpForm({ ...expForm, title: e.target.value })}
              className="sm:col-span-2 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs text-[#171717] disabled:opacity-50"
            />
            <select
              value={expForm.category}
              disabled={!allowPay}
              onChange={(e) => setExpForm({ ...expForm, category: e.target.value })}
              className="h-8 rounded-lg border border-[#d5d7da] bg-white px-2.5 text-xs font-medium text-[#171717] disabled:opacity-50"
            >
              <option value="OPERATIONS">Operations</option>
              <option value="MARKETING">Marketing / Ads</option>
              <option value="INFRASTRUCTURE">Cloud / Tech</option>
              <option value="PAYROLL">Staff Payroll</option>
              <option value="PACKAGING">Bags &amp; Kits</option>
            </select>
            <input
              type="number"
              placeholder="Base Amount (₹)"
              value={expForm.baseAmount}
              disabled={!allowPay}
              onChange={(e) => setExpForm({ ...expForm, baseAmount: e.target.value })}
              className="h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs text-[#171717] disabled:opacity-50"
            />
            <select
              value={expForm.gstRate}
              disabled={!allowPay}
              onChange={(e) => setExpForm({ ...expForm, gstRate: e.target.value })}
              className="h-8 rounded-lg border border-[#d5d7da] bg-white px-2.5 text-xs font-medium text-[#171717] disabled:opacity-50"
            >
              <option value="0">0% GST (Exempt)</option>
              <option value="5">5% GST</option>
              <option value="12">12% GST</option>
              <option value="18">18% GST (ITC)</option>
            </select>
            <input
              placeholder="City"
              value={expForm.city}
              disabled={!allowPay}
              onChange={(e) => setExpForm({ ...expForm, city: e.target.value })}
              className="h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs text-[#171717] disabled:opacity-50"
            />
            <label className="sm:col-span-2 inline-flex items-center gap-2 text-xs text-[#171717] cursor-pointer">
              <input
                type="checkbox"
                checked={expForm.itcEligible}
                disabled={!allowPay}
                onChange={(e) => setExpForm({ ...expForm, itcEligible: e.target.checked })}
              />
              <span>Eligible for Input Tax Credit (ITC)</span>
            </label>
            <button
              type="button"
              disabled={!allowPay || !expForm.title.trim() || !expForm.baseAmount || addExpMut.isPending}
              onClick={() =>
                addExpMut.mutate({
                  title: expForm.title.trim(),
                  category: expForm.category,
                  baseAmount: Number(expForm.baseAmount || 0),
                  gstRate: Number(expForm.gstRate || 0),
                  itcEligible: expForm.itcEligible,
                  city: expForm.city || "All Cities",
                  vendor: expForm.vendor || "Admin",
                })
              }
              className="inline-flex items-center justify-center gap-1 h-8 rounded-lg bg-[#171717] text-white text-xs font-semibold disabled:opacity-40 cursor-pointer"
            >
              <Plus className="size-3.5" />
              <span>Add Expense</span>
            </button>
          </div>

          <div className="divide-y divide-[#e5e5e5]/70 max-h-96 overflow-y-auto pt-1">
            {expenses.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#717680]">
                No expenses logged in selected range.
              </div>
            ) : (
              expenses.map((ex) => (
                <div
                  key={ex.id}
                  className="py-2.5 px-1 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-[#171717] truncate">{ex.title}</p>
                    <p className="text-[11px] text-[#717680]">
                      {ex.ymd} · {ex.category} · {ex.city}
                      {Number(ex.gstAmount || 0) > 0
                        ? ` · ITC ${formatExactInr(ex.gstAmount)}`
                        : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-semibold text-[#171717] tabular-nums">
                      {formatExactInr(ex.totalAmount)}
                    </span>
                    <button
                      type="button"
                      disabled={!allowPay}
                      title={!allowPay ? "Requires finance-engine:payment permission" : "Delete Expense"}
                      onClick={() => delExpMut.mutate(ex.id)}
                      className="p-1.5 rounded-lg border border-[#d5d7da] text-[#717680] hover:text-[#eb4137] disabled:opacity-40 cursor-pointer"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </PanelCard>

        <PanelCard
          title={`Tax Challans Paid (${formatExactInr(d?.totalChallansPaid)})`}
          icon={<Receipt className="size-4" />}
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pb-4 border-b border-[#e5e5e5]">
            <input
              placeholder="CPIN Number"
              value={challanForm.cpin}
              disabled={!allowPay}
              onChange={(e) => setChallanForm({ ...challanForm, cpin: e.target.value })}
              className="h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-mono text-[#171717] disabled:opacity-50"
            />
            <input
              placeholder="Period (e.g. Dec 2026)"
              value={challanForm.taxPeriod}
              disabled={!allowPay}
              onChange={(e) => setChallanForm({ ...challanForm, taxPeriod: e.target.value })}
              className="h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs text-[#171717] disabled:opacity-50"
            />
            <input
              type="date"
              value={challanForm.paymentDate}
              disabled={!allowPay}
              onChange={(e) => setChallanForm({ ...challanForm, paymentDate: e.target.value })}
              className="h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs text-[#171717] disabled:opacity-50"
            />
            <input
              type="number"
              placeholder="CGST (₹)"
              value={challanForm.cgstPaid}
              disabled={!allowPay}
              onChange={(e) => setChallanForm({ ...challanForm, cgstPaid: e.target.value })}
              className="h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs text-[#171717] disabled:opacity-50"
            />
            <input
              type="number"
              placeholder="SGST (₹)"
              value={challanForm.sgstPaid}
              disabled={!allowPay}
              onChange={(e) => setChallanForm({ ...challanForm, sgstPaid: e.target.value })}
              className="h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs text-[#171717] disabled:opacity-50"
            />
            <input
              type="number"
              placeholder="IGST (₹)"
              value={challanForm.igstPaid}
              disabled={!allowPay}
              onChange={(e) => setChallanForm({ ...challanForm, igstPaid: e.target.value })}
              className="h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs text-[#171717] disabled:opacity-50"
            />
            <button
              type="button"
              disabled={!allowPay || !challanForm.cpin.trim() || addChallanMut.isPending}
              onClick={() =>
                addChallanMut.mutate({
                  cpin: challanForm.cpin.trim(),
                  taxPeriod: challanForm.taxPeriod,
                  paymentDate: challanForm.paymentDate,
                  cgstPaid: Number(challanForm.cgstPaid || 0),
                  sgstPaid: Number(challanForm.sgstPaid || 0),
                  igstPaid: Number(challanForm.igstPaid || 0),
                })
              }
              className="sm:col-span-3 inline-flex items-center justify-center gap-1 h-8 rounded-lg bg-[#286cf0] hover:bg-[#1f5ad1] text-white text-xs font-semibold disabled:opacity-40 cursor-pointer"
            >
              <Plus className="size-3.5" />
              <span>Record Challan Payment</span>
            </button>
          </div>

          <div className="divide-y divide-[#e5e5e5]/70 max-h-96 overflow-y-auto pt-1">
            {challans.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#717680]">
                No tax challans recorded yet.
              </div>
            ) : (
              challans.map((ch) => (
                <div
                  key={ch.id}
                  className="py-2.5 px-1 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-mono font-semibold text-[#171717]">CPIN: {ch.cpin}</p>
                    <p className="text-[11px] text-[#717680]">
                      {ch.paymentDate} · {ch.taxPeriod}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-semibold text-[#05ac5f] tabular-nums">
                      {formatExactInr(ch.totalAmount)}
                    </span>
                    <button
                      type="button"
                      disabled={!allowPay}
                      title={!allowPay ? "Requires finance-engine:payment permission" : "Remove Challan"}
                      onClick={() => delChallanMut.mutate(ch.id)}
                      className="p-1.5 rounded-lg border border-[#d5d7da] text-[#717680] hover:text-[#eb4137] disabled:opacity-40 cursor-pointer"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </PanelCard>
      </div>
    </div>
  );
}

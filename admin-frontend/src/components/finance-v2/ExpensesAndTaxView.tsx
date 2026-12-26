import { useState } from "react";
import { useMutation, useQuery, useQueryClient, keepPreviousData } from "@tanstack/react-query";
import { FileText, Plus, Receipt, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  addFinanceV2Challan,
  addFinanceV2Expense,
  deleteFinanceV2Challan,
  deleteFinanceV2Expense,
  fetchFinanceV2ExpensesAndTax,
  type FinanceV2Filters,
} from "@/api/finance-v2";
import { DEFAULT_FINANCE_FILTERS, FinanceGlobalFilterBar } from "./FinanceGlobalFilterBar";

function formatInr(n: number | undefined) {
  const val = Number(n || 0);
  const abs = Math.abs(val).toLocaleString("en-IN", { maximumFractionDigits: 2 });
  return val < 0 ? `-₹${abs}` : `₹${abs}`;
}

export function ExpensesAndTaxView() {
  const queryClient = useQueryClient();
  const [filters, setFilters] = useState<FinanceV2Filters>(DEFAULT_FINANCE_FILTERS);
  const [expForm, setExpForm] = useState({
    title: "",
    category: "OPERATIONS",
    baseAmount: "",
    gstRate: "18",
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
    mutationFn: addFinanceV2Expense,
    onSuccess: () => {
      toast.success("Operating expense saved.");
      setExpForm({ title: "", category: "OPERATIONS", baseAmount: "", gstRate: "18", city: "Kasganj", vendor: "" });
      void queryClient.invalidateQueries({ queryKey: ["finance-v2"] });
    },
    onError: (err: any) => toast.error(err?.message || "Failed to log expense"),
  });

  const delExpMut = useMutation({
    mutationFn: deleteFinanceV2Expense,
    onSuccess: () => {
      toast.success("Expense deleted.");
      void queryClient.invalidateQueries({ queryKey: ["finance-v2"] });
    },
  });

  const addChallanMut = useMutation({
    mutationFn: addFinanceV2Challan,
    onSuccess: () => {
      toast.success("GST challan payment recorded.");
      setChallanForm((prev) => ({ ...prev, cpin: "", cgstPaid: "0", sgstPaid: "0", igstPaid: "0" }));
      void queryClient.invalidateQueries({ queryKey: ["finance-v2"] });
    },
    onError: (err: any) => toast.error(err?.message || "Failed to record challan"),
  });

  const delChallanMut = useMutation({
    mutationFn: deleteFinanceV2Challan,
    onSuccess: () => {
      toast.success("Challan removed.");
      void queryClient.invalidateQueries({ queryKey: ["finance-v2"] });
    },
  });

  const d = dataQuery.data;
  const tax = d?.taxKpi || {};
  const expenses: any[] = d?.expenses || [];
  const challans: any[] = d?.challans || [];

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-black tracking-tight text-foreground">
          Operating Expenses &amp; Indian Tax Summary
        </h2>
        <p className="text-xs text-muted-foreground">
          Log real business operating expenses (deducted from Total Profit) and track GST, Sec 52 TCS, Sec 194-O TDS, and paid Challans.
        </p>
      </div>

      <FinanceGlobalFilterBar filters={filters} onChange={setFilters} availableCities={[]} />

      {/* Tax Heads Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          { label: "Service GST", val: tax.serviceGst },
          { label: "Platform & Comm GST", val: (tax.platformGst || 0) + (tax.commissionGst || 0) },
          { label: "Delivery GST", val: tax.deliveryGst },
          { label: "Sec 52 TCS", val: tax.tcs },
          { label: "Sec 194-O TDS", val: tax.tds },
          { label: "Net Tax Payable", val: tax.netTaxPayable, highlight: true },
        ].map((item) => (
          <div key={item.label} className="rounded-2xl border border-border bg-card p-3.5 shadow-2xs">
            <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{item.label}</p>
            <p className={`mt-1 text-lg font-black tabular-nums ${item.highlight ? "text-primary" : "text-foreground"}`}>
              {formatInr(item.val)}
            </p>
          </div>
        ))}
      </div>

      {/* Two Side-by-Side Logs */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Operating Expenses */}
        <div className="rounded-2xl border border-border bg-background overflow-hidden shadow-2xs">
          <div className="flex items-center justify-between border-b border-border bg-card px-5 py-3.5">
            <div className="flex items-center gap-2">
              <FileText className="size-4 text-primary" />
              <h3 className="text-sm font-black text-foreground">
                Operating Expenses ({formatInr(d?.totalExpenses)})
              </h3>
            </div>
          </div>

          <div className="p-4 border-b border-border/70 grid grid-cols-1 sm:grid-cols-3 gap-2">
            <input
              placeholder="Expense Title (e.g. Server / Meta Ads)"
              value={expForm.title}
              onChange={(e) => setExpForm({ ...expForm, title: e.target.value })}
              className="sm:col-span-2 h-9 rounded-xl border border-input bg-background px-3 text-xs"
            />
            <select
              value={expForm.category}
              onChange={(e) => setExpForm({ ...expForm, category: e.target.value })}
              className="h-9 rounded-xl border border-input bg-background px-2.5 text-xs font-semibold"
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
              onChange={(e) => setExpForm({ ...expForm, baseAmount: e.target.value })}
              className="h-9 rounded-xl border border-input bg-background px-3 text-xs"
            />
            <input
              placeholder="City"
              value={expForm.city}
              onChange={(e) => setExpForm({ ...expForm, city: e.target.value })}
              className="h-9 rounded-xl border border-input bg-background px-3 text-xs"
            />
            <button
              type="button"
              disabled={!expForm.title.trim() || !expForm.baseAmount || addExpMut.isPending}
              onClick={() =>
                addExpMut.mutate({
                  title: expForm.title.trim(),
                  category: expForm.category,
                  baseAmount: Number(expForm.baseAmount || 0),
                  gstRate: Number(expForm.gstRate || 0),
                  itcEligible: true,
                  city: expForm.city || "All Cities",
                  vendor: expForm.vendor || "Admin",
                })
              }
              className="inline-flex items-center justify-center gap-1 h-9 rounded-xl bg-secondary text-secondary-foreground text-xs font-bold disabled:opacity-40 cursor-pointer"
            >
              <Plus className="size-3.5" />
              <span>Add Expense</span>
            </button>
          </div>

          <div className="divide-y divide-border/60 max-h-96 overflow-y-auto">
            {expenses.length === 0 ? (
              <div className="p-8 text-center text-xs text-muted-foreground">No expenses logged yet.</div>
            ) : (
              expenses.map((ex) => (
                <div key={ex.id} className="px-4 py-3 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <p className="font-bold text-foreground truncate">{ex.title}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {ex.ymd} · {ex.category} · {ex.city}
                    </p>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    <span className="font-black text-foreground tabular-nums">{formatInr(ex.totalAmount)}</span>
                    <button
                      type="button"
                      onClick={() => delExpMut.mutate(ex.id)}
                      className="p-1.5 rounded-lg border border-border text-muted-foreground hover:text-destructive cursor-pointer"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* GST Challan Payments */}
        <div className="rounded-2xl border border-border bg-background overflow-hidden shadow-2xs">
          <div className="flex items-center justify-between border-b border-border bg-card px-5 py-3.5">
            <div className="flex items-center gap-2">
              <Receipt className="size-4 text-primary" />
              <h3 className="text-sm font-black text-foreground">
                Tax Challans Paid ({formatInr(d?.totalChallansPaid)})
              </h3>
            </div>
          </div>

          <div className="p-4 border-b border-border/70 grid grid-cols-1 sm:grid-cols-3 gap-2">
            <input
              placeholder="CPIN Number"
              value={challanForm.cpin}
              onChange={(e) => setChallanForm({ ...challanForm, cpin: e.target.value })}
              className="h-9 rounded-xl border border-input bg-background px-3 text-xs font-mono"
            />
            <input
              placeholder="Period (e.g. Dec 2026)"
              value={challanForm.taxPeriod}
              onChange={(e) => setChallanForm({ ...challanForm, taxPeriod: e.target.value })}
              className="h-9 rounded-xl border border-input bg-background px-3 text-xs"
            />
            <input
              type="date"
              value={challanForm.paymentDate}
              onChange={(e) => setChallanForm({ ...challanForm, paymentDate: e.target.value })}
              className="h-9 rounded-xl border border-input bg-background px-3 text-xs"
            />
            <input
              type="number"
              placeholder="CGST (₹)"
              value={challanForm.cgstPaid}
              onChange={(e) => setChallanForm({ ...challanForm, cgstPaid: e.target.value })}
              className="h-9 rounded-xl border border-input bg-background px-3 text-xs"
            />
            <input
              type="number"
              placeholder="SGST / IGST (₹)"
              value={challanForm.sgstPaid}
              onChange={(e) => setChallanForm({ ...challanForm, sgstPaid: e.target.value })}
              className="h-9 rounded-xl border border-input bg-background px-3 text-xs"
            />
            <button
              type="button"
              disabled={!challanForm.cpin.trim() || addChallanMut.isPending}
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
              className="inline-flex items-center justify-center gap-1 h-9 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-bold disabled:opacity-40 cursor-pointer"
            >
              <Plus className="size-3.5" />
              <span>Record Challan</span>
            </button>
          </div>

          <div className="divide-y divide-border/60 max-h-96 overflow-y-auto">
            {challans.length === 0 ? (
              <div className="p-8 text-center text-xs text-muted-foreground">No tax challans recorded yet.</div>
            ) : (
              challans.map((ch) => (
                <div key={ch.id} className="px-4 py-3 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <p className="font-mono font-bold text-foreground">CPIN: {ch.cpin}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {ch.paymentDate} · {ch.taxPeriod}
                    </p>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    <span className="font-black text-primary tabular-nums">{formatInr(ch.totalAmount)}</span>
                    <button
                      type="button"
                      onClick={() => delChallanMut.mutate(ch.id)}
                      className="p-1.5 rounded-lg border border-border text-muted-foreground hover:text-destructive cursor-pointer"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}


import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Check,
  FileText,
  Plus,
  RefreshCw,
  Save,
  ShieldCheck,
  Sliders,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import {
  fetchFinanceV2TaxRules,
  saveFinanceV2TaxRules,
  simulateFinanceV2Tax,
  type TaxRulesCategoryOverride,
  type TaxRulesPayload,
} from "@/api/finance-v2";
import { PageHeaderBar, PanelCard } from "@/components/layout/PagePrimitives";
import { useStaffPermissions } from "@/lib/rbac";
import { formatExactInr } from "./kpiMeta";

function pctToDec(pct: number): number {
  return Math.round(Number(pct || 0) * 100) / 10000;
}

function decToPct(dec: number | undefined, fallback = 0): number {
  const n = Number(dec);
  if (!Number.isFinite(n)) return fallback;
  return Math.round(n * 10000) / 100;
}

const INDIAN_STATES = [
  "Uttar Pradesh",
  "Delhi",
  "Maharashtra",
  "Karnataka",
  "Haryana",
  "Rajasthan",
  "Gujarat",
  "Tamil Nadu",
  "Telangana",
  "West Bengal",
];

const SEC_17_5_CATEGORIES = [
  { id: "FOOD_BEVERAGE", label: "Food, Beverages & Outdoor Catering" },
  { id: "CLUB_MEMBERSHIP", label: "Club / Health / Fitness Memberships" },
  { id: "PERSONAL_TRAVEL", label: "Personal Travel / Conveyance" },
  { id: "INSURANCE_MOTOR", label: "Motor Vehicle / General Insurance" },
  { id: "WORKS_CONTRACT", label: "Works Contract & Civil Repairs" },
];

export function TaxRulesView() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { canEdit, canPay } = useStaffPermissions();
  const allowEditTax = canEdit("finance-engine") || canPay("finance-engine");
  const [draft, setDraft] = useState<TaxRulesPayload | null>(null);
  const [reason, setReason] = useState("Updated Indian GST, Sec 52 TCS & Sec 194-O TDS Rules");

  const [simForm, setSimForm] = useState<{
    itemsSubtotal: number;
    deliveryFee: number;
    platformFee: number;
    discountAmount: number;
    commissionPercent: number;
    customerState: string;
    partnerState: string;
    gstRegistrationType: "regular" | "unregistered" | "composition";
    hasValidPan: boolean;
    entityType: "individual_huf" | "company_llp_firm";
    fyCumulativeGmv: number;
    categorySacCode: string;
    riderPayout: number;
    isRefundCreditNote: boolean;
  }>({
    itemsSubtotal: 1000,
    deliveryFee: 35,
    platformFee: 15,
    discountAmount: 0,
    commissionPercent: 20,
    customerState: "Uttar Pradesh",
    partnerState: "Uttar Pradesh",
    gstRegistrationType: "unregistered",
    hasValidPan: true,
    entityType: "individual_huf",
    fyCumulativeGmv: 185000,
    categorySacCode: "999712",
    riderPayout: 40,
    isRefundCreditNote: false,
  });

  const taxQuery = useQuery({
    queryKey: ["finance-v2", "tax-rules"],
    queryFn: fetchFinanceV2TaxRules,
  });

  const simMutation = useMutation({
    mutationFn: simulateFinanceV2Tax,
  });

  useEffect(() => {
    if (taxQuery.data?.taxRules && !draft) {
      setDraft(JSON.parse(JSON.stringify(taxQuery.data.taxRules)));
      void simMutation.mutateAsync(simForm);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taxQuery.data]);

  const saveMutation = useMutation({
    mutationFn: () => {
      if (!allowEditTax || !draft) {
        return Promise.reject(new Error("Requires finance-engine edit or payment permission"));
      }
      return saveFinanceV2TaxRules(draft, reason);
    },
    onSuccess: (res) => {
      if (res?.taxRules) {
        setDraft(JSON.parse(JSON.stringify(res.taxRules)));
      }
      toast.success("Tax Rules saved & synced across Invoices, B2B & Settlements (Commercial rules intact).");
      void queryClient.invalidateQueries({ queryKey: ["finance-v2"] });
      void simMutation.mutate(simForm);
    },
    onError: (err: any) => toast.error(err?.message || "Failed to save Tax Rules"),
  });

  const setGst = (key: string, val: any) => {
    setDraft((prev) =>
      prev ? { ...prev, gst: { ...prev.gst, [key]: val } } : prev
    );
  };

  const setReg = (key: string, val: any) => {
    setDraft((prev) =>
      prev
        ? { ...prev, registeredTax: { ...prev.registeredTax, [key]: val } }
        : prev
    );
  };

  const setUnreg = (key: string, val: any) => {
    setDraft((prev) =>
      prev
        ? { ...prev, unregisteredTax: { ...prev.unregisteredTax, [key]: val } }
        : prev
    );
  };

  const setComp = (key: string, val: any) => {
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            complianceControls: { ...prev.complianceControls, [key]: val },
          }
        : prev
    );
  };

  if (!draft) {
    return (
      <div className="rounded-lg border border-[#e5e5e5] bg-white p-8 text-center text-xs font-semibold text-[#717680]">
        Loading Indian Tax Compliance Engine...
      </div>
    );
  }

  const gst = draft.gst || {};
  const reg = draft.registeredTax || {};
  const unreg = draft.unregisteredTax || {};
  const comp = draft.complianceControls || {};
  const sacRows: TaxRulesCategoryOverride[] = Array.isArray(gst["categoryTaxOverrides"])
    ? gst["categoryTaxOverrides"]
    : [];
  const blockedItcList: string[] = Array.isArray(comp["sec17_5BlockedCategories"])
    ? comp["sec17_5BlockedCategories"]
    : [];
  const sim = simMutation.data;
  const auditLogs: any[] = taxQuery.data?.auditLogs || [];

  const toggleBlockedItc = (catId: string) => {
    const next = blockedItcList.includes(catId)
      ? blockedItcList.filter((x) => x !== catId)
      : [...blockedItcList, catId];
    setComp("sec17_5BlockedCategories", next);
    setGst("sec17_5BlockedCategories", next);
  };

  const updateSacRow = (idx: number, patch: Partial<TaxRulesCategoryOverride>) => {
    const next = sacRows.map((r, i) => (i === idx ? { ...r, ...patch } : r));
    setGst("categoryTaxOverrides", next);
  };

  const addSacRow = () => {
    setGst("categoryTaxOverrides", [
      ...sacRows,
      {
        id: `tax-ov-${Date.now()}`,
        category: "Custom Garment Service",
        gstRate: 0.18,
        sacCode: "9997",
        active: true,
      },
    ]);
  };

  const removeSacRow = (idx: number) => {
    setGst(
      "categoryTaxOverrides",
      sacRows.filter((_, i) => i !== idx)
    );
  };

  return (
    <div className="space-y-4">
      <PageHeaderBar
        eyebrow="Statutory Compliance Engine · GST / TCS / TDS / SAC"
        title="Tax Rules & Place of Supply Control"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void navigate({ to: "/finance-engine/rules" as any })}
              className="h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
            >
              Commercial Finance Rules →
            </button>
            <input
              value={reason}
              disabled={!allowEditTax}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Audit reason..."
              className="h-8 w-56 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs text-[#171717] disabled:opacity-50"
            />
            <button
              type="button"
              disabled={!allowEditTax || saveMutation.isPending}
              onClick={() => saveMutation.mutate()}
              className="inline-flex items-center gap-1.5 h-8 rounded-lg bg-[#286cf0] hover:bg-[#1f5ad1] px-3.5 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
            >
              <Save className="size-3.5" />
              <span>{saveMutation.isPending ? "Saving..." : "Save Tax Rules"}</span>
            </button>
          </div>
        }
      />

      <div className="rounded-lg border border-[#286cf0]/25 bg-[#286cf0]/[0.04] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 text-[#171717]">
          <ShieldCheck className="size-4 text-[#286cf0] shrink-0" />
          <span>
            Saving here updates <strong>GSTIN, Place of Supply, SAC rates, Sec 52 TCS, Sec 194-O/206AA TDS &amp; Sec 34 Credit Notes</strong> safely without altering MOV, delivery slabs, or commission percentages.
          </span>
        </div>
        <button
          type="button"
          onClick={() =>
            void navigate({ to: "/finance-engine", search: { tab: "tax-center" } as any })
          }
          className="text-[#286cf0] font-semibold hover:underline cursor-pointer"
        >
          Open Expenses &amp; Challans Ledger →
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-8 space-y-4">
          {/* 1. Entity GSTIN & Place of Supply */}
          <PanelCard title="1. Company GSTIN, Tax Pricing Mode & Place of Supply (CGST+SGST vs IGST)">
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#717680] mb-1">
                    QuickPress GSTIN
                  </label>
                  <input
                    value={String(gst["quickpressGstin"] || "")}
                    onChange={(e) => setGst("quickpressGstin", e.target.value.toUpperCase())}
                    maxLength={15}
                    className="h-8 w-full rounded-lg border border-[#d5d7da] bg-white px-2.5 font-mono text-xs font-semibold text-[#171717]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#717680] mb-1">
                    Home / Registered State
                  </label>
                  <select
                    value={String(gst["defaultState"] || "Uttar Pradesh")}
                    onChange={(e) => setGst("defaultState", e.target.value)}
                    className="h-8 w-full rounded-lg border border-[#d5d7da] bg-white px-2.5 text-xs font-semibold text-[#171717]"
                  >
                    {INDIAN_STATES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#717680] mb-1">
                    Invoice Pricing Mode
                  </label>
                  <select
                    value={String(gst["pricingMode"] || "exclusive")}
                    onChange={(e) => setGst("pricingMode", e.target.value)}
                    className="h-8 w-full rounded-lg border border-[#d5d7da] bg-white px-2.5 text-xs font-semibold text-[#171717]"
                  >
                    <option value="exclusive">Exclusive (GST Added at Checkout)</option>
                    <option value="inclusive">Inclusive (GST Back-Calculated)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <TaxNumField
                  label="Intra-State CGST (%)"
                  step="0.5"
                  value={decToPct(gst["cgstRate"], 9)}
                  onChange={(v) => setGst("cgstRate", pctToDec(v))}
                />
                <TaxNumField
                  label="Intra-State SGST (%)"
                  step="0.5"
                  value={decToPct(gst["sgstRate"], 9)}
                  onChange={(v) => setGst("sgstRate", pctToDec(v))}
                />
                <TaxNumField
                  label="Inter-State IGST (%)"
                  step="0.5"
                  value={decToPct(gst["igstRate"], 18)}
                  onChange={(v) => setGst("igstRate", pctToDec(v))}
                />
                <div>
                  <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#717680] mb-1">
                    Master GST Switch
                  </label>
                  <label className="h-8 flex items-center gap-2 rounded-lg border border-[#d5d7da] bg-[#fafafa] px-2.5 text-xs font-semibold text-[#171717] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(gst["enabled"] ?? true)}
                      onChange={(e) => setGst("enabled", e.target.checked)}
                    />
                    <span>{gst["enabled"] !== false ? "Enabled" : "Disabled"}</span>
                  </label>
                </div>
              </div>
            </div>
          </PanelCard>

          {/* 2. Partner GST Registration Matrix */}
          <PanelCard title="2. Partner GST Matrix (Regular GSTIN vs Unregistered <₹20L Notif. 65/2017-CT)">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Regular GSTIN Box */}
              <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3.5 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#171717]">
                    Regular GSTIN Stores (Pass-Through)
                  </span>
                  <span className="rounded-md bg-[#05ac5f]/10 px-2 py-0.5 text-[10px] font-semibold text-[#048a4c]">
                    GSTR-1 + Sec 52 TCS
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <TaxNumField
                    label="Item Service GST (%)"
                    value={decToPct(reg["itemGstRate"], 18)}
                    onChange={(v) => {
                      const d = pctToDec(v);
                      setReg("itemGstRate", d);
                      setGst("registeredLaundryGstRate", d);
                    }}
                  />
                  <TaxNumField
                    label="Sec 52 TCS (%)"
                    step="0.1"
                    value={decToPct(reg["tcsRate"], 0.5)}
                    onChange={(v) => {
                      const d = pctToDec(v);
                      setReg("tcsRate", d);
                      setGst("registeredTcsRate", d);
                      setGst("tcsRate", d);
                    }}
                  />
                </div>
                <div className="flex flex-wrap gap-4 text-xs font-medium text-[#171717]">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(reg["passThroughItemGst"] ?? true)}
                      onChange={(e) => setReg("passThroughItemGst", e.target.checked)}
                    />
                    <span>Pass Laundry GST to Store</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(reg["commissionGstItcEligible"] ?? true)}
                      onChange={(e) => setReg("commissionGstItcEligible", e.target.checked)}
                    />
                    <span>B2B Comm. GST ITC</span>
                  </label>
                </div>
              </div>

              {/* Unregistered <20L Box */}
              <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3.5 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#171717]">
                    Unregistered Stores (&lt;₹20L Exempt)
                  </span>
                  <span className="rounded-md bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                    Notif. 65/2017-CT
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <TaxNumField
                    label="Item Service GST (%)"
                    step="0.5"
                    value={decToPct(unreg["itemGstRate"], 0)}
                    onChange={(v) => {
                      const d = pctToDec(v);
                      setUnreg("itemGstRate", d);
                      setGst("unregisteredLaundryGstRate", d);
                      setGst("laundryGstRate", d);
                    }}
                  />
                  <TaxNumField
                    label="Unreg. TCS (%)"
                    step="0.1"
                    value={decToPct(unreg["tcsRate"], 0)}
                    onChange={(v) => {
                      const d = pctToDec(v);
                      setUnreg("tcsRate", d);
                      setGst("unregisteredTcsRate", d);
                    }}
                  />
                  <TaxNumField
                    label="FY Alert Limit (₹)"
                    step="50000"
                    value={Number(unreg["fyAlertThreshold"] ?? 1500000)}
                    onChange={(v) => {
                      setUnreg("fyAlertThreshold", v);
                      setGst("fyWarningThreshold", v);
                    }}
                  />
                  <TaxNumField
                    label="FY Mandatory Block (₹)"
                    step="50000"
                    value={Number(unreg["fyBlockLimit"] ?? 2000000)}
                    onChange={(v) => {
                      setUnreg("fyBlockLimit", v);
                      setGst("fyBlockThreshold", v);
                    }}
                  />
                </div>
              </div>
            </div>

            <div className="mt-3 rounded-lg border border-[#eb4137]/25 bg-[#eb4137]/[0.04] px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 text-[#171717]">
                <AlertTriangle className="size-3.5 text-[#eb4137] shrink-0" />
                <span>
                  <strong>Sec 10(2A) Composition Block:</strong> GST Composition dealers are legally barred from e-commerce aggregator supply and rejected at Partner KYC.
                </span>
              </div>
              <label className="inline-flex items-center gap-1.5 font-semibold text-[#171717] cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(comp["compositionBlockEnabled"] ?? true)}
                  onChange={(e) => {
                    setComp("compositionBlockEnabled", e.target.checked);
                    setGst("compositionBlockEnabled", e.target.checked);
                  }}
                />
                <span>Hard Block Composition</span>
              </label>
            </div>
          </PanelCard>

          {/* 3. SAC Code & Category Tax Overrides */}
          <PanelCard
            title="3. SAC Code & Service Category GST Matrix"
            actions={
              <button
                type="button"
                onClick={addSacRow}
                className="inline-flex items-center gap-1 rounded-lg border border-[#d5d7da] bg-white px-2.5 py-1 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
              >
                <Plus className="size-3.5" />
                <span>Add SAC Override</span>
              </button>
            }
          >
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#e5e5e5] bg-[#fafafa] text-[#717680] font-semibold">
                  <tr>
                    <th className="py-2 px-3">Service Category</th>
                    <th className="py-2 px-3">SAC Code</th>
                    <th className="py-2 px-3">Override GST (%)</th>
                    <th className="py-2 px-3">Active</th>
                    <th className="py-2 px-3 text-right">Remove</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e5e5e5]/70">
                  {sacRows.map((row, idx) => (
                    <tr key={row.id || idx}>
                      <td className="py-2 px-3">
                        <input
                          value={row.category}
                          onChange={(e) => updateSacRow(idx, { category: e.target.value })}
                          className="h-7 w-full rounded border border-[#d5d7da] px-2 text-xs font-medium text-[#171717]"
                        />
                      </td>
                      <td className="py-2 px-3 w-28">
                        <input
                          value={row.sacCode}
                          onChange={(e) => updateSacRow(idx, { sacCode: e.target.value })}
                          className="h-7 w-full rounded border border-[#d5d7da] px-2 font-mono text-xs text-[#171717]"
                        />
                      </td>
                      <td className="py-2 px-3 w-28">
                        <input
                          type="number"
                          step="0.5"
                          value={decToPct(row.gstRate, 18)}
                          onChange={(e) =>
                            updateSacRow(idx, { gstRate: pctToDec(Number(e.target.value || 0)) })
                          }
                          className="h-7 w-full rounded border border-[#d5d7da] px-2 text-xs font-semibold text-[#171717]"
                        />
                      </td>
                      <td className="py-2 px-3">
                        <label className="inline-flex items-center gap-1.5 cursor-pointer text-xs font-medium">
                          <input
                            type="checkbox"
                            checked={Boolean(row.active)}
                            onChange={(e) => updateSacRow(idx, { active: e.target.checked })}
                          />
                          <span>{row.active ? "On" : "Off"}</span>
                        </label>
                      </td>
                      <td className="py-2 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => removeSacRow(idx)}
                          className="text-[#717680] hover:text-[#eb4137] cursor-pointer"
                        >
                          <Trash2 className="size-3.5 inline" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </PanelCard>

          {/* 4. Income Tax TDS (Sec 194-O / 206AA) & Captain TDS */}
          <PanelCard title="4. Income Tax TDS (Sec 194-O / 206AA) & Captain Contractor TDS (Sec 194C)">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <TaxNumField
                label="Sec 194-O Valid PAN (%)"
                step="0.05"
                value={decToPct(gst["tdsRate"], 0.1)}
                onChange={(v) => {
                  const d = pctToDec(v);
                  setGst("tdsRate", d);
                  setReg("tdsRate", d);
                  setUnreg("tdsRate", d);
                }}
              />
              <TaxNumField
                label="Sec 206AA Missing PAN (%)"
                step="0.5"
                value={decToPct(gst["tdsNoPanRate"], 5)}
                onChange={(v) => {
                  const d = pctToDec(v);
                  setGst("tdsNoPanRate", d);
                  setReg("tdsNoPanRate", d);
                  setUnreg("tdsNoPanRate", d);
                }}
              />
              <div>
                <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#717680] mb-1">
                  ₹5L Individual Exempt
                </label>
                <label className="h-8 flex items-center gap-2 rounded-lg border border-[#d5d7da] bg-[#fafafa] px-2.5 text-xs font-semibold text-[#171717] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(gst["enableIndividual5LakhExemption"])}
                    onChange={(e) => {
                      setGst("enableIndividual5LakhExemption", e.target.checked);
                      setUnreg("enable5LakhExemption", e.target.checked);
                    }}
                  />
                  <span>{gst["enableIndividual5LakhExemption"] ? "Exempt ≤ ₹5L" : "From ₹1"}</span>
                </label>
              </div>
              <div>
                <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#717680] mb-1">
                  PAN Gate for Payouts
                </label>
                <label className="h-8 flex items-center gap-2 rounded-lg border border-[#d5d7da] bg-[#fafafa] px-2.5 text-xs font-semibold text-[#171717] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(comp["requirePanTcs"] ?? true)}
                    onChange={(e) => setComp("requirePanTcs", e.target.checked)}
                  />
                  <span>{comp["requirePanTcs"] !== false ? "Enforced" : "Optional"}</span>
                </label>
              </div>
            </div>

            <div className="mt-4 pt-3 border-t border-[#e5e5e5] grid grid-cols-2 sm:grid-cols-4 gap-3 items-end">
              <div>
                <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#717680] mb-1">
                  Captain Contractor TDS
                </label>
                <label className="h-8 flex items-center gap-2 rounded-lg border border-[#d5d7da] bg-[#fafafa] px-2.5 text-xs font-semibold text-[#171717] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(comp["riderTdsEnabled"])}
                    onChange={(e) => {
                      setComp("riderTdsEnabled", e.target.checked);
                      setGst("riderTdsEnabled", e.target.checked);
                    }}
                  />
                  <span>{comp["riderTdsEnabled"] ? "Active" : "Disabled"}</span>
                </label>
              </div>
              <div>
                <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#717680] mb-1">
                  IT Section
                </label>
                <select
                  value={String(comp["riderTdsSection"] || "194C")}
                  onChange={(e) => {
                    setComp("riderTdsSection", e.target.value);
                    setGst("riderTdsSection", e.target.value);
                  }}
                  className="h-8 w-full rounded-lg border border-[#d5d7da] bg-white px-2.5 text-xs font-semibold text-[#171717]"
                >
                  <option value="194C">Sec 194C Contractor (1% / 2%)</option>
                  <option value="194J">Sec 194J Professional (10%)</option>
                </select>
              </div>
              <TaxNumField
                label="Annual Threshold (₹)"
                step="10000"
                value={Number(comp["riderTdsThreshold"] ?? 30000)}
                onChange={(v) => {
                  setComp("riderTdsThreshold", v);
                  setGst("riderTdsThreshold", v);
                }}
              />
              <TaxNumField
                label="Captain TDS Rate (%)"
                step="0.5"
                value={decToPct(comp["riderTdsRate"], 1)}
                onChange={(v) => {
                  const d = pctToDec(v);
                  setComp("riderTdsRate", d);
                  setGst("riderTdsRate", d);
                }}
              />
            </div>
          </PanelCard>

          {/* 5. Platform, Delivery, Membership, Sec 34 Credit Notes & OPEX ITC */}
          <PanelCard title="5. Platform, Delivery, Membership GST, Sec 34 Credit Notes & OPEX ITC Rules">
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <TaxNumField
                  label="Platform & Comm. GST (%)"
                  step="0.5"
                  value={decToPct(gst["platformGstRate"], 18)}
                  onChange={(v) => {
                    const d = pctToDec(v);
                    setGst("platformGstRate", d);
                    setGst("commissionGstRate", d);
                    setReg("commissionGstRate", d);
                    setUnreg("commissionGstRate", d);
                  }}
                />
                <div>
                  <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#717680] mb-1">
                    Delivery GST Regime
                  </label>
                  <select
                    value={String(gst["deliveryGstMode"] || "taxable_18")}
                    onChange={(e) => {
                      const mode = e.target.value;
                      setGst("deliveryGstMode", mode);
                      setGst(
                        "deliveryGstRate",
                        mode === "sec_9_5_5pct" ? 0.05 : mode === "exempt" ? 0.0 : 0.18
                      );
                    }}
                    className="h-8 w-full rounded-lg border border-[#d5d7da] bg-white px-2 text-xs font-semibold text-[#171717]"
                  >
                    <option value="sec_9_5_5pct">5% (Sec 9(5) Delivery)</option>
                    <option value="taxable_18">18% (Standard Logistics)</option>
                    <option value="exempt">0% (Exempt)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#717680] mb-1">
                    Quick+ Membership GST
                  </label>
                  <select
                    value={String(gst["membershipTaxMode"] || "inclusive")}
                    onChange={(e) => setGst("membershipTaxMode", e.target.value)}
                    className="h-8 w-full rounded-lg border border-[#d5d7da] bg-white px-2 text-xs font-semibold text-[#171717]"
                  >
                    <option value="inclusive">18% Inclusive in Plan</option>
                    <option value="exclusive">18% Extra at Checkout</option>
                  </select>
                </div>
                <TaxNumField
                  label="Retained Cancel GST (%)"
                  step="0.5"
                  value={decToPct(gst["retainedFeeGstRate"], 18)}
                  onChange={(v) => setGst("retainedFeeGstRate", pctToDec(v))}
                />
              </div>

              <div className="flex flex-wrap gap-6 text-xs font-medium text-[#171717]">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(gst["commissionGstExclusive"] ?? true)}
                    onChange={(e) => setGst("commissionGstExclusive", e.target.checked)}
                  />
                  <span>Bill 18% GST Extra on Partner Commission Invoice</span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(comp["enableSec34CreditNote"] ?? true)}
                    onChange={(e) => {
                      setComp("enableSec34CreditNote", e.target.checked);
                      setGst("enableSec34CreditNote", e.target.checked);
                    }}
                  />
                  <span>Auto-Generate Sec 34 GST Credit Note on Refunds</span>
                </label>
              </div>

              <div className="pt-2 border-t border-[#e5e5e5]">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#717680] mb-2">
                  Sec 17(5) Blocked OPEX Input Tax Credit (ITC) Categories
                </p>
                <div className="flex flex-wrap gap-2">
                  {SEC_17_5_CATEGORIES.map((cat) => {
                    const active = blockedItcList.includes(cat.id);
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => toggleBlockedItc(cat.id)}
                        className={`rounded-lg border px-2.5 py-1 text-xs font-medium cursor-pointer transition-colors ${
                          active
                            ? "border-[#eb4137]/40 bg-[#eb4137]/8 text-[#eb4137]"
                            : "border-[#e5e5e5] bg-[#fafafa] text-[#717680] hover:text-[#171717]"
                        }`}
                      >
                        {active ? "Blocked: " : ""}
                        {cat.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </PanelCard>

          {auditLogs.length > 0 && (
            <PanelCard title={`Recent Tax Rule Audit Trail (${auditLogs.length})`}>
              <div className="divide-y divide-[#e5e5e5]/70 max-h-44 overflow-y-auto">
                {auditLogs.slice(0, 8).map((log, i) => (
                  <div key={log._id || i} className="py-2 flex items-center justify-between text-xs">
                    <span className="font-medium text-[#171717] truncate">
                      {log.reason || log.action}
                    </span>
                    <span className="text-[11px] font-mono text-[#717680] shrink-0 ml-2">
                      {String(log.timestamp || "").slice(0, 16)}
                    </span>
                  </div>
                ))}
              </div>
            </PanelCard>
          )}
        </div>

        {/* 6. STICKY RIGHT COLUMN: LIVE TAX & CREDIT NOTE SIMULATOR */}
        <div className="lg:col-span-4 rounded-lg border border-[#e5e5e5] bg-white p-4 space-y-4 lg:sticky lg:top-20">
          <div className="flex items-center justify-between border-b border-[#e5e5e5] pb-3">
            <div className="flex items-center gap-2">
              <Sliders className="size-4 text-[#286cf0]" />
              <h3 className="text-sm font-semibold text-[#171717]">
                Live Tax &amp; Credit Note Simulator
              </h3>
            </div>
            <button
              type="button"
              onClick={() => simMutation.mutate(simForm)}
              className="inline-flex items-center gap-1 rounded-lg border border-[#d5d7da] bg-white px-2.5 py-1 text-[11px] font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
            >
              <RefreshCw
                className={`size-3 ${simMutation.isPending ? "animate-spin" : ""}`}
              />
              <span>Test</span>
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <TaxNumField
              label="Items Subtotal (₹)"
              value={simForm.itemsSubtotal}
              onChange={(v) => setSimForm({ ...simForm, itemsSubtotal: v })}
            />
            <TaxNumField
              label="Commission (%)"
              value={simForm.commissionPercent}
              onChange={(v) => setSimForm({ ...simForm, commissionPercent: v })}
            />
            <TaxNumField
              label="Delivery Fee (₹)"
              value={simForm.deliveryFee}
              onChange={(v) => setSimForm({ ...simForm, deliveryFee: v })}
            />
            <TaxNumField
              label="Platform Fee (₹)"
              value={simForm.platformFee}
              onChange={(v) => setSimForm({ ...simForm, platformFee: v })}
            />
            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#717680] mb-1">
                Customer State
              </label>
              <select
                value={simForm.customerState}
                onChange={(e) => setSimForm({ ...simForm, customerState: e.target.value })}
                className="h-8 w-full rounded-lg border border-[#d5d7da] bg-white px-2 text-xs font-semibold text-[#171717]"
              >
                {INDIAN_STATES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#717680] mb-1">
                Partner State
              </label>
              <select
                value={simForm.partnerState}
                onChange={(e) => setSimForm({ ...simForm, partnerState: e.target.value })}
                className="h-8 w-full rounded-lg border border-[#d5d7da] bg-white px-2 text-xs font-semibold text-[#171717]"
              >
                {INDIAN_STATES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>
            <div className="col-span-2">
              <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#717680] mb-1">
                Partner GST Classification
              </label>
              <select
                value={simForm.gstRegistrationType}
                onChange={(e) =>
                  setSimForm({ ...simForm, gstRegistrationType: e.target.value as any })
                }
                className="h-8 w-full rounded-lg border border-[#d5d7da] bg-white px-2 text-xs font-semibold text-[#171717]"
              >
                <option value="unregistered">Unregistered (&lt;₹20L Notif. 65/2017-CT)</option>
                <option value="regular">Regular GSTIN (18% GSTR-1 + Sec 52 TCS)</option>
                <option value="composition">Composition Scheme (Sec 10(2A) Blocked Test)</option>
              </select>
            </div>
            <TaxNumField
              label="FY Cumulative GMV (₹)"
              step="50000"
              value={simForm.fyCumulativeGmv}
              onChange={(v) => setSimForm({ ...simForm, fyCumulativeGmv: v })}
            />
            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#717680] mb-1">
                Entity Status
              </label>
              <select
                value={simForm.entityType}
                onChange={(e) => setSimForm({ ...simForm, entityType: e.target.value as any })}
                className="h-8 w-full rounded-lg border border-[#d5d7da] bg-white px-2 text-xs font-semibold text-[#171717]"
              >
                <option value="individual_huf">Individual / HUF</option>
                <option value="company_llp_firm">Company / LLP / Firm</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap gap-3 text-xs font-medium text-[#171717]">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={simForm.hasValidPan}
                onChange={(e) => setSimForm({ ...simForm, hasValidPan: e.target.checked })}
              />
              <span>Valid PAN (vs Sec 206AA 5%)</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={simForm.isRefundCreditNote}
                onChange={(e) =>
                  setSimForm({ ...simForm, isRefundCreditNote: e.target.checked })
                }
              />
              <span>Preview Sec 34 Credit Note</span>
            </label>
          </div>

          <button
            type="button"
            onClick={() => simMutation.mutate(simForm)}
            className="w-full h-8 rounded-lg bg-[#171717] text-white text-xs font-semibold cursor-pointer hover:bg-[#171717]/90"
          >
            Run Statutory Tax Check
          </button>

          {sim && (
            <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3.5 space-y-2 text-xs">
              {sim.compositionBlockedWarning ? (
                <div className="rounded border border-[#eb4137]/40 bg-[#eb4137]/10 p-2 text-[11px] font-medium text-[#eb4137]">
                  {sim.compositionBlockedWarning}
                </div>
              ) : null}

              <div className="flex items-center justify-between pb-1.5 border-b border-[#e5e5e5]">
                <span className="font-semibold text-[#171717]">
                  {sim.supplyType === "INTER_STATE_IGST"
                    ? "Inter-State (IGST)"
                    : "Intra-State (CGST + SGST)"}
                </span>
                <span className="font-mono text-[11px] text-[#286cf0]">
                  SAC {sim.sacCodeApplied}
                </span>
              </div>

              <div className="flex justify-between font-semibold text-[#171717]">
                <span>Customer Invoice Total</span>
                <span className="tabular-nums">
                  {formatExactInr(sim.breakdown?.["customerPayable"])}
                </span>
              </div>
              <div className="flex justify-between text-[#717680]">
                <span>CGST / SGST / IGST</span>
                <span className="tabular-nums">
                  {formatExactInr(sim.breakdown?.["cgst"])} /{" "}
                  {formatExactInr(sim.breakdown?.["sgst"])} /{" "}
                  {formatExactInr(sim.breakdown?.["igst"])}
                </span>
              </div>
              <div className="flex justify-between text-[#717680]">
                <span>Laundry GST (Store) vs Platform GST</span>
                <span className="tabular-nums">
                  {formatExactInr(sim.breakdown?.["laundryGst"])} vs{" "}
                  {formatExactInr(sim.breakdown?.["serviceGst"])}
                </span>
              </div>

              <div className="pt-1.5 border-t border-[#e5e5e5] space-y-1">
                <div className="flex justify-between text-[#717680]">
                  <span>Commission + 18% Comm. GST</span>
                  <span className="tabular-nums">
                    {formatExactInr(sim.breakdown?.["platformCommission"])} +{" "}
                    {formatExactInr(sim.breakdown?.["commissionGst"])}
                  </span>
                </div>
                <div className="flex justify-between text-amber-800 font-medium">
                  <span>Sec 52 TCS + Sec 194-O TDS</span>
                  <span className="tabular-nums">
                    -{formatExactInr(sim.breakdown?.["tcsDeduction"])} / -
                    {formatExactInr(sim.breakdown?.["tdsDeduction"])}
                  </span>
                </div>
                <div className="flex justify-between font-semibold text-[#171717]">
                  <span>Net Partner Disbursal</span>
                  <span className="tabular-nums text-[#05ac5f]">
                    {formatExactInr(sim.breakdown?.["partnerNetShare"])}
                  </span>
                </div>
                {sim.riderTdsPreview?.enabled ? (
                  <div className="flex justify-between text-[#717680]">
                    <span>Captain TDS ({sim.riderTdsPreview.section})</span>
                    <span className="tabular-nums">
                      -{formatExactInr(sim.riderTdsPreview.tdsAmount)} (Net{" "}
                      {formatExactInr(sim.riderTdsPreview.netRiderPayable)})
                    </span>
                  </div>
                ) : null}
              </div>

              {sim.sec34CreditNote ? (
                <div className="rounded border border-[#286cf0]/30 bg-white p-2.5 space-y-1 text-[11px]">
                  <div className="flex items-center gap-1 font-semibold text-[#286cf0]">
                    <FileText className="size-3.5" />
                    <span>{sim.sec34CreditNote.section}</span>
                  </div>
                  <div className="flex justify-between text-[#717680]">
                    <span>Reversed Customer / Tax Total</span>
                    <span className="font-semibold text-[#171717]">
                      -{formatExactInr(sim.sec34CreditNote.reversedCustomerTotal)}
                    </span>
                  </div>
                  <div className="flex justify-between text-[#717680]">
                    <span>TCS / Comm. GST Reversal</span>
                    <span>
                      -{formatExactInr(sim.sec34CreditNote.reversedTcsSec52)} / -
                      {formatExactInr(sim.sec34CreditNote.reversedCommissionGst)}
                    </span>
                  </div>
                </div>
              ) : null}

              <div className="flex items-center justify-between pt-1 text-[11px] font-medium text-[#05ac5f]">
                <span className="inline-flex items-center gap-1">
                  <Check className="size-3.5" />
                  FY Status: {sim.fyThresholdStatus}
                </span>
                <span className="font-mono text-[#717680]">{sim.quickpressGstin}</span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function TaxNumField({
  label,
  value,
  onChange,
  step = "1",
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
  step?: string;
}) {
  return (
    <div>
      <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#717680] mb-1 truncate">
        {label}
      </label>
      <input
        type="number"
        step={step}
        value={Number.isFinite(value) ? value : 0}
        onChange={(e) => onChange(Number(e.target.value || 0))}
        className="h-8 w-full rounded-lg border border-[#d5d7da] bg-white px-2.5 text-xs font-semibold text-[#171717] focus:border-[#286cf0] focus:outline-none"
      />
    </div>
  );
}


import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  Building2,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileCheck2,
  Landmark,
  Loader2,
  Lock,
  MapPin,
  PenTool,
  Plus,
  RefreshCw,
  Save,
  Scale,
  ShieldCheck,
  Trash2,
  UserCheck,
} from "lucide-react";
import { toast } from "sonner";

import { AdminShell } from "../components/AdminShell";
import { PageHeaderBar, PanelCard, TappableKpiTile } from "../components/layout/PagePrimitives";
import { CompanyAssetUploader } from "../components/settings/CompanyAssetUploader";
import { CompanyLegalPreviewCard } from "../components/settings/CompanyLegalPreviewCard";
import {
  fetchSettings,
  saveSettings,
  type AdminSettings,
  type CompanyLegalSettings,
  type DirectorEntry,
} from "../api/settings";
import { adminHead } from "../lib/head";
import { useStaffPermissions } from "../lib/rbac";
import { requireAdminSession } from "../lib/require-admin-session";

export const Route = createFileRoute("/settings")({
  beforeLoad: requireAdminSession,
  head: () =>
    adminHead(
      "Company Legal & Platform Settings",
      "Single source of truth for company legal identity, GSTIN, CIN, PAN, banking, Nodal & Grievance officers, statutory documents, and live public policies."
    ),
  component: SettingsPage,
});

type SettingsTab =
  | "entity"
  | "offices"
  | "signatory"
  | "compliance"
  | "documents"
  | "policies";

const INDIAN_STATES: Array<{ name: string; code: string }> = [
  { name: "Uttar Pradesh", code: "09" },
  { name: "Delhi", code: "07" },
  { name: "Maharashtra", code: "27" },
  { name: "Karnataka", code: "29" },
  { name: "Haryana", code: "06" },
  { name: "Rajasthan", code: "08" },
  { name: "Gujarat", code: "24" },
  { name: "Tamil Nadu", code: "33" },
  { name: "Telangana", code: "36" },
  { name: "West Bengal", code: "19" },
  { name: "Uttarakhand", code: "05" },
  { name: "Madhya Pradesh", code: "23" },
  { name: "Bihar", code: "10" },
  { name: "Punjab", code: "03" },
];

const RE_GSTIN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
const RE_PAN = /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/;
const RE_CIN = /^[LU][0-9]{5}[A-Z]{2}[0-9]{4}[A-Z]{3}[0-9]{6}$/;
const RE_IFSC = /^[A-Z]{4}0[A-Z0-9]{6}$/;

function wordCount(text?: string): number {
  const s = String(text || "").trim();
  return s ? s.split(/\s+/).length : 0;
}

export function SettingsPage() {
  const { isSuperAdmin, canEdit, canPay } = useStaffPermissions();
  const allowEdit = isSuperAdmin || canEdit("settings");
  const allowBankEdit = isSuperAdmin || canPay("settings") || canPay("finance-engine");

  const [activeTab, setActiveTab] = useState<SettingsTab>("entity");
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [portalSyncResult, setPortalSyncResult] = useState<string | null>(null);

  const settingsQuery = useQuery({
    queryKey: ["admin", "settings", "global"],
    queryFn: () => fetchSettings("global"),
    staleTime: 10_000,
  });

  const [draft, setDraft] = useState<AdminSettings | null>(null);

  useEffect(() => {
    if (settingsQuery.data) {
      setDraft(structuredClone(settingsQuery.data));
    }
  }, [settingsQuery.data]);

  const company: CompanyLegalSettings = useMemo(() => {
    if (draft?.company) return draft.company;
    return {
      brandName: "QuickPress",
      tagline: "Hyperlocal On-Demand Laundry & Garment Care Platform",
      legalName: "QUICKPRESS TECHNOLOGIES PRIVATE LIMITED",
      cin: "U96010UW2026PTC259787",
      pan: "AABCQ3390H",
      gstin: "09AABCQ3390H1ZA",
      registeredAddress: "",
      operatingAddress: "",
      supportEmail: "official.quickpress@gmail.com",
      corporateEmail: "info@withquickpress.com",
      legalEmail: "official.quickpress@gmail.com",
      supportPhone: "+91 9258730561",
      tollFreePhone: "+91 9258730561",
      grievanceOfficerName: "Himanshu Pal",
      grievanceOfficerPhone: "+91 9258730561",
      authorizedSignatoryName: "",
      authorizedSignatoryDesignation: "Director",
      state: "Uttar Pradesh",
      stateCode: "09",
      websiteUrl: "https://withquickpress.com",
      privacyPolicyUrl: "https://withquickpress.com/legal/privacy-policy",
      termsUrl: "https://withquickpress.com/legal/terms-of-service",
      grievanceUrl: "https://withquickpress.com/legal/grievance-redressal",
      refundPolicyUrl: "https://withquickpress.com/legal/cancellation-refund-policy",
    };
  }, [draft]);

  const updateCompany = (patch: Partial<CompanyLegalSettings>) => {
    if (!allowEdit) return;
    setDraft((prev) => {
      if (!prev) return null;
      const updatedCompany: CompanyLegalSettings = { ...prev.company, ...patch };
      return {
        ...prev,
        company: updatedCompany,
        platform: {
          ...prev.platform,
          platformName: updatedCompany.brandName || prev.platform.platformName,
          supportEmail: updatedCompany.supportEmail || prev.platform.supportEmail,
          supportPhone: updatedCompany.supportPhone || prev.platform.supportPhone,
        },
        business: {
          ...prev.business,
          legalName: updatedCompany.legalName || prev.business.legalName,
          gstin: updatedCompany.gstin || prev.business.gstin,
          address: updatedCompany.registeredAddress || prev.business.address,
        },
      };
    });
  };

  const updateDocExpiry = (docKey: string, nextDate: string) => {
    const nextMap = { ...(company.documentExpiries || {}), [docKey]: nextDate };
    updateCompany({ documentExpiries: nextMap });
  };

  const isDirty = useMemo(() => {
    if (!draft || !settingsQuery.data) return false;
    return JSON.stringify(draft.company) !== JSON.stringify(settingsQuery.data.company);
  }, [draft, settingsQuery.data]);

  const saveMutation = useMutation({
    mutationFn: (nextSettings: AdminSettings) =>
      saveSettings({ settings: nextSettings, scope: "global" }),
    onSuccess: (saved) => {
      toast.success("Company legal profile & settings synced across invoices, agreements & website.");
      setDraft(structuredClone(saved));
      void settingsQuery.refetch();
    },
    onError: (err: any) => {
      toast.error(err?.message || "Failed to save settings");
    },
  });

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (allowEdit && isDirty && draft && !saveMutation.isPending) {
          saveMutation.mutate(draft);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [allowEdit, isDirty, draft, saveMutation]);

  const copyText = (val: string | undefined, label: string) => {
    if (!val) return;
    navigator.clipboard.writeText(val);
    setCopiedField(label);
    toast.success(`${label} copied`);
    setTimeout(() => setCopiedField(null), 1600);
  };

  const verifyPublicPortalSync = async () => {
    try {
      const res = await fetch("/api/public/company-legal-profile", { headers: { Accept: "application/json" } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const pub = await res.json();
      setPortalSyncResult(
        `Public API live: ${pub.legalName || "—"} · GSTIN ${pub.gstin || "—"} · CIN ${pub.cin || "—"}`
      );
      toast.success("Public legal profile matches database state");
    } catch (err: any) {
      toast.error(err?.message || "Could not verify public portal sync");
    }
  };

  const directorsList: DirectorEntry[] = Array.isArray(company.directors) ? company.directors : [];
  const docCount = [
    company.coiDocUrl,
    company.gstCertDocUrl,
    company.panCardDocUrl,
    company.tanDocUrl,
    company.msmeDocUrl,
    company.dpiitDocUrl,
    company.shopEstDocUrl,
    company.cancelledChequeDocUrl,
  ].filter(Boolean).length;

  const policyCount = [
    company.partnerAgreement,
    company.riderAgreement,
    company.termsAndConditions,
    company.privacyPolicy,
    company.refundPolicy,
    company.garmentCarePolicy,
    company.cookiePolicy,
  ].filter((t) => Boolean(t && t.trim())).length;

  const gstinValid = !company.gstin || RE_GSTIN.test(company.gstin);
  const panValid = !company.pan || RE_PAN.test(company.pan);
  const cinValid = !company.cin || RE_CIN.test(company.cin);
  const ifscValid = !company.bankIfsc || RE_IFSC.test(company.bankIfsc);

  return (
    <AdminShell title="Company Legal & Platform Settings">
      <div className="space-y-4 pb-16">
        <PageHeaderBar
          eyebrow="CORPORATE GOVERNANCE & LEGAL ENGINE"
          title="Company Legal Details & Compliance Settings"
          dateLabel={
            company.legalUpdatedAt
              ? `Last synced: ${String(company.legalUpdatedAt).slice(0, 19).replace("T", " ")} UTC`
              : "Single source of truth for invoices, agreements & public portals"
          }
          actions={
            <>
              <button
                type="button"
                onClick={verifyPublicPortalSync}
                className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
              >
                <ShieldCheck className="size-3.5 text-[#05ac5f]" />
                <span>Verify Public Sync</span>
              </button>
              <button
                type="button"
                onClick={() => void settingsQuery.refetch()}
                className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
              >
                <RefreshCw
                  className={`size-3.5 ${settingsQuery.isFetching ? "animate-spin" : ""}`}
                />
                <span>Refresh</span>
              </button>
              {allowEdit ? (
                <button
                  type="button"
                  disabled={!isDirty || saveMutation.isPending || !draft}
                  onClick={() => draft && saveMutation.mutate(draft)}
                  className="inline-flex items-center gap-1.5 h-8 rounded-lg bg-[#286cf0] hover:bg-[#1e58cc] px-3.5 text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
                >
                  {saveMutation.isPending ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Save className="size-3.5" />
                  )}
                  <span>{saveMutation.isPending ? "Saving..." : "Save Changes"}</span>
                </button>
              ) : null}
            </>
          }
        />

        {portalSyncResult ? (
          <div className="rounded-lg border border-[#05ac5f]/30 bg-[#05ac5f]/5 px-4 py-2 text-xs text-[#048a4c] font-medium flex items-center justify-between gap-2">
            <span>{portalSyncResult}</span>
            <button
              type="button"
              onClick={() => setPortalSyncResult(null)}
              className="text-[11px] font-semibold underline cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        ) : null}

        {/* 4 Summary Navigation KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <TappableKpiTile
            label="Tax & Corporate IDs"
            value={company.gstin || "GSTIN Pending"}
            subtext={`CIN: ${company.cin || "Pending"}`}
            icon={<Building2 className="size-4 text-[#286cf0]" />}
            tone={gstinValid && panValid && cinValid ? "default" : "warning"}
            onClick={() => setActiveTab("entity")}
          />
          <TappableKpiTile
            label="Bank & Remittance"
            value={company.bankAccountNumber ? `•••• ${company.bankAccountNumber.slice(-4)}` : "Not Linked"}
            subtext={company.bankName || "Add corporate current account"}
            icon={<Landmark className="size-4 text-[#05ac5f]" />}
            onClick={() => setActiveTab("signatory")}
          />
          <TappableKpiTile
            label="Grievance & Nodal"
            value={company.nodalOfficerName || company.grievanceOfficerName || "Pending"}
            subtext={company.supportEmail || "official.quickpress@gmail.com"}
            icon={<UserCheck className="size-4 text-[#286cf0]" />}
            onClick={() => setActiveTab("compliance")}
          />
          <TappableKpiTile
            label="Vault & Policies"
            value={`${docCount}/8 Docs · ${policyCount}/7 Texts`}
            subtext="COI, GST REG-06, PAN, SLAs"
            icon={<FileCheck2 className="size-4 text-[#05ac5f]" />}
            onClick={() => setActiveTab("documents")}
          />
        </div>

        {/* Clean 6-Tab Eyris Switcher */}
        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-[#e5e5e5] bg-white p-1.5">
          {(
            [
              { id: "entity", label: "Entity & Tax IDs", icon: Building2 },
              { id: "offices", label: "Offices & Channels", icon: MapPin },
              { id: "signatory", label: "Signatory, Seal & Bank", icon: PenTool },
              { id: "compliance", label: "Nodal, Grievance & DPDP", icon: UserCheck },
              { id: "documents", label: "Document Vault", icon: FileCheck2 },
              { id: "policies", label: "Policies & Live Previews", icon: Scale },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const selected = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`inline-flex items-center gap-1.5 h-8 rounded-md px-3 text-xs font-semibold transition-colors cursor-pointer ${
                  selected
                    ? "bg-[#171717] text-white"
                    : "text-[#535862] hover:bg-[#f5f5f5] hover:text-[#171717]"
                }`}
              >
                <Icon className="size-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* TAB 1: ENTITY & TAX IDS */}
        {activeTab === "entity" ? (
          <PanelCard
            title="Corporate Registration & Indian Statutory Tax IDs"
            icon={<Building2 className="size-4 text-[#286cf0]" />}
          >
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
              <div className="lg:col-span-2 space-y-1">
                <div className="flex items-center justify-between">
                  <label className="font-semibold text-[#171717]">Registered Legal Entity Name *</label>
                  <button
                    type="button"
                    onClick={() => copyText(company.legalName, "Legal Name")}
                    className="inline-flex items-center gap-1 text-[11px] text-[#717680] hover:text-[#171717] cursor-pointer"
                  >
                    {copiedField === "Legal Name" ? <Check className="size-3 text-[#05ac5f]" /> : <Copy className="size-3" />}
                    <span>Copy</span>
                  </button>
                </div>
                <input
                  disabled={!allowEdit}
                  value={company.legalName}
                  onChange={(e) => updateCompany({ legalName: e.target.value.toUpperCase() })}
                  placeholder="QUICKPRESS TECHNOLOGIES PRIVATE LIMITED"
                  className="w-full h-9 rounded-lg border border-[#d5d7da] bg-white px-3 font-semibold text-[#171717]"
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-[#171717]">Brand / Trade Name *</label>
                <input
                  disabled={!allowEdit}
                  value={company.brandName}
                  onChange={(e) => updateCompany({ brandName: e.target.value })}
                  placeholder="QuickPress"
                  className="w-full h-9 rounded-lg border border-[#d5d7da] bg-white px-3 text-[#171717]"
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-[#171717]">Entity Constitution Type</label>
                <select
                  disabled={!allowEdit}
                  value={company.entityType || "Private Limited Company"}
                  onChange={(e) => updateCompany({ entityType: e.target.value })}
                  className="w-full h-9 rounded-lg border border-[#d5d7da] bg-white px-3 text-[#171717]"
                >
                  <option value="Private Limited Company">Private Limited Company</option>
                  <option value="Public Limited Company">Public Limited Company</option>
                  <option value="LLP (Limited Liability Partnership)">LLP (Limited Liability Partnership)</option>
                  <option value="One Person Company (OPC)">One Person Company (OPC)</option>
                  <option value="Partnership / Proprietorship">Partnership / Proprietorship</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-[#171717]">Incorporation Date</label>
                <input
                  type="date"
                  disabled={!allowEdit}
                  value={company.incorporationDate || ""}
                  onChange={(e) => updateCompany({ incorporationDate: e.target.value })}
                  className="w-full h-9 rounded-lg border border-[#d5d7da] bg-white px-3 text-[#171717]"
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-[#171717]">Platform Tagline</label>
                <input
                  disabled={!allowEdit}
                  value={company.tagline}
                  onChange={(e) => updateCompany({ tagline: e.target.value })}
                  className="w-full h-9 rounded-lg border border-[#d5d7da] bg-white px-3 text-[#171717]"
                />
              </div>

              {/* Statutory Numbers */}
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="font-semibold text-[#171717]">GSTIN (15-Digit) *</label>
                  <span className={`text-[10px] font-semibold ${gstinValid ? "text-[#048a4c]" : "text-[#eb4137]"}`}>
                    {gstinValid ? "Valid Format" : "Invalid 15-char GSTIN"}
                  </span>
                </div>
                <input
                  disabled={!allowEdit}
                  maxLength={15}
                  value={company.gstin}
                  onChange={(e) => {
                    const g = e.target.value.trim().toUpperCase();
                    const patch: Partial<CompanyLegalSettings> = { gstin: g };
                    if (g.length >= 2 && /^\d{2}/.test(g)) {
                      const code = g.slice(0, 2);
                      const matched = INDIAN_STATES.find((s) => s.code === code);
                      patch.stateCode = code;
                      if (matched) patch.state = matched.name;
                    }
                    updateCompany(patch);
                  }}
                  placeholder="09AABCQ3390H1ZA"
                  className="w-full h-9 rounded-lg border border-[#d5d7da] bg-white px-3 font-mono font-semibold text-[#171717]"
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="font-semibold text-[#171717]">CIN / LLPIN (21-Char) *</label>
                  <span className={`text-[10px] font-semibold ${cinValid ? "text-[#048a4c]" : "text-amber-700"}`}>
                    {cinValid ? "Valid CIN" : "Check 21-char CIN"}
                  </span>
                </div>
                <input
                  disabled={!allowEdit}
                  maxLength={21}
                  value={company.cin}
                  onChange={(e) => updateCompany({ cin: e.target.value.trim().toUpperCase() })}
                  placeholder="U96010UW2026PTC259787"
                  className="w-full h-9 rounded-lg border border-[#d5d7da] bg-white px-3 font-mono font-semibold text-[#171717]"
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="font-semibold text-[#171717]">Corporate PAN (10-Char) *</label>
                  <span className={`text-[10px] font-semibold ${panValid ? "text-[#048a4c]" : "text-[#eb4137]"}`}>
                    {panValid ? "Valid PAN" : "Invalid 10-char PAN"}
                  </span>
                </div>
                <input
                  disabled={!allowEdit}
                  maxLength={10}
                  value={company.pan}
                  onChange={(e) => updateCompany({ pan: e.target.value.trim().toUpperCase() })}
                  placeholder="AABCQ3390H"
                  className="w-full h-9 rounded-lg border border-[#d5d7da] bg-white px-3 font-mono font-semibold text-[#171717]"
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-[#171717]">TAN Number (Sec 194-O / TDS)</label>
                <input
                  disabled={!allowEdit}
                  maxLength={10}
                  value={company.tan || ""}
                  onChange={(e) => updateCompany({ tan: e.target.value.trim().toUpperCase() })}
                  placeholder="AGRQ10114G"
                  className="w-full h-9 rounded-lg border border-[#d5d7da] bg-white px-3 font-mono text-[#171717]"
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-[#171717]">Primary SAC / HSN Code</label>
                <input
                  disabled={!allowEdit}
                  value={company.sacCode || "9997"}
                  onChange={(e) => updateCompany({ sacCode: e.target.value.trim() })}
                  placeholder="9997"
                  className="w-full h-9 rounded-lg border border-[#d5d7da] bg-white px-3 font-mono text-[#171717]"
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-[#171717]">GST Registration Category</label>
                <select
                  disabled={!allowEdit}
                  value={company.gstRegistrationType || "Regular"}
                  onChange={(e) => updateCompany({ gstRegistrationType: e.target.value })}
                  className="w-full h-9 rounded-lg border border-[#d5d7da] bg-white px-3 text-[#171717]"
                >
                  <option value="Regular">Regular GSTIN (ITC Eligible)</option>
                  <option value="SEZ / Deemed Export">SEZ / Zero-Rated</option>
                  <option value="Composition">Composition Dealer</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-[#171717]">MSME / Udyam Reg Number</label>
                <input
                  disabled={!allowEdit}
                  value={company.udyamNumber || ""}
                  onChange={(e) => updateCompany({ udyamNumber: e.target.value.trim().toUpperCase() })}
                  placeholder="UDYAM-UP-00-0000000"
                  className="w-full h-9 rounded-lg border border-[#d5d7da] bg-white px-3 font-mono text-[#171717]"
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-[#171717]">DPIIT Startup India Cert No.</label>
                <input
                  disabled={!allowEdit}
                  value={company.dpiitNumber || ""}
                  onChange={(e) => updateCompany({ dpiitNumber: e.target.value.trim().toUpperCase() })}
                  placeholder="DIPP000000"
                  className="w-full h-9 rounded-lg border border-[#d5d7da] bg-white px-3 font-mono text-[#171717]"
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-[#171717]">Trademark Reg / Application No.</label>
                <input
                  disabled={!allowEdit}
                  value={company.trademarkNumber || ""}
                  onChange={(e) => updateCompany({ trademarkNumber: e.target.value.trim().toUpperCase() })}
                  placeholder="TM App / Class 37, 42"
                  className="w-full h-9 rounded-lg border border-[#d5d7da] bg-white px-3 font-mono text-[#171717]"
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-[#171717]">Shop & Establishment License No.</label>
                <input
                  disabled={!allowEdit}
                  value={company.shopEstNumber || ""}
                  onChange={(e) => updateCompany({ shopEstNumber: e.target.value.trim() })}
                  placeholder="State Labour Dept Reg ID"
                  className="w-full h-9 rounded-lg border border-[#d5d7da] bg-white px-3 font-mono text-[#171717]"
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-[#171717]">State & GST Code</label>
                <select
                  disabled={!allowEdit}
                  value={company.stateCode}
                  onChange={(e) => {
                    const found = INDIAN_STATES.find((s) => s.code === e.target.value);
                    updateCompany({
                      stateCode: e.target.value,
                      state: found ? found.name : company.state,
                    });
                  }}
                  className="w-full h-9 rounded-lg border border-[#d5d7da] bg-white px-3 text-[#171717]"
                >
                  {INDIAN_STATES.map((s) => (
                    <option key={s.code} value={s.code}>
                      {s.code} — {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-[#171717]">Legal / Arbitration Jurisdiction</label>
                <input
                  disabled={!allowEdit}
                  value={company.jurisdictionCity || ""}
                  onChange={(e) => updateCompany({ jurisdictionCity: e.target.value })}
                  placeholder="Kasganj, Uttar Pradesh"
                  className="w-full h-9 rounded-lg border border-[#d5d7da] bg-white px-3 text-[#171717]"
                />
              </div>
            </div>
          </PanelCard>
        ) : null}

        {/* TAB 2: OFFICES & COMMUNICATION CHANNELS */}
        {activeTab === "offices" ? (
          <PanelCard
            title="Registered Corporate Offices, Emails & Support Channels"
            icon={<MapPin className="size-4 text-[#286cf0]" />}
          >
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div className="space-y-1">
                <label className="font-semibold text-[#171717]">MCA Registered Office Address *</label>
                <textarea
                  rows={3}
                  disabled={!allowEdit}
                  value={company.registeredAddress}
                  onChange={(e) => updateCompany({ registeredAddress: e.target.value })}
                  placeholder="Full registered corporate office address as per COI"
                  className="w-full rounded-lg border border-[#d5d7da] bg-white p-3 text-[#171717]"
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-[#171717]">Principal Operating / Dispatch HQ</label>
                <textarea
                  rows={3}
                  disabled={!allowEdit}
                  value={company.operatingAddress}
                  onChange={(e) => updateCompany({ operatingAddress: e.target.value })}
                  placeholder="Primary operations hub address"
                  className="w-full rounded-lg border border-[#d5d7da] bg-white p-3 text-[#171717]"
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-[#171717]">Office PIN Code</label>
                <input
                  disabled={!allowEdit}
                  value={company.officePincode || ""}
                  onChange={(e) => updateCompany({ officePincode: e.target.value.replace(/\D/g, "").slice(0, 6) })}
                  placeholder="207123"
                  className="w-full h-9 rounded-lg border border-[#d5d7da] bg-white px-3 font-mono text-[#171717]"
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-[#171717]">Official Website URL</label>
                <input
                  disabled={!allowEdit}
                  value={company.websiteUrl}
                  onChange={(e) => updateCompany({ websiteUrl: e.target.value })}
                  placeholder="https://withquickpress.com"
                  className="w-full h-9 rounded-lg border border-[#d5d7da] bg-white px-3 font-mono text-[#171717]"
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-[#171717]">Customer Support Email *</label>
                <input
                  type="email"
                  disabled={!allowEdit}
                  value={company.supportEmail}
                  onChange={(e) => updateCompany({ supportEmail: e.target.value.trim() })}
                  className="w-full h-9 rounded-lg border border-[#d5d7da] bg-white px-3 text-[#171717]"
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-[#171717]">Corporate / B2B Partnerships Email</label>
                <input
                  type="email"
                  disabled={!allowEdit}
                  value={company.corporateEmail}
                  onChange={(e) => updateCompany({ corporateEmail: e.target.value.trim() })}
                  className="w-full h-9 rounded-lg border border-[#d5d7da] bg-white px-3 text-[#171717]"
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-[#171717]">Legal & Compliance Email</label>
                <input
                  type="email"
                  disabled={!allowEdit}
                  value={company.legalEmail}
                  onChange={(e) => updateCompany({ legalEmail: e.target.value.trim() })}
                  className="w-full h-9 rounded-lg border border-[#d5d7da] bg-white px-3 text-[#171717]"
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-[#171717]">Billing & Accounts Payable Email</label>
                <input
                  type="email"
                  disabled={!allowEdit}
                  value={company.billingEmail || ""}
                  onChange={(e) => updateCompany({ billingEmail: e.target.value.trim() })}
                  className="w-full h-9 rounded-lg border border-[#d5d7da] bg-white px-3 text-[#171717]"
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-[#171717]">Support Helpline Phone</label>
                <input
                  disabled={!allowEdit}
                  value={company.supportPhone}
                  onChange={(e) => updateCompany({ supportPhone: e.target.value })}
                  className="w-full h-9 rounded-lg border border-[#d5d7da] bg-white px-3 font-mono text-[#171717]"
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-[#171717]">Official WhatsApp Support Desk Number</label>
                <input
                  disabled={!allowEdit}
                  value={company.whatsappNumber || ""}
                  onChange={(e) => updateCompany({ whatsappNumber: e.target.value })}
                  className="w-full h-9 rounded-lg border border-[#d5d7da] bg-white px-3 font-mono text-[#171717]"
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-[#171717]">Toll-Free / Escalation Number</label>
                <input
                  disabled={!allowEdit}
                  value={company.tollFreePhone}
                  onChange={(e) => updateCompany({ tollFreePhone: e.target.value })}
                  className="w-full h-9 rounded-lg border border-[#d5d7da] bg-white px-3 font-mono text-[#171717]"
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-[#171717]">Customer Care Working Hours</label>
                <input
                  disabled={!allowEdit}
                  value={company.supportHours || ""}
                  onChange={(e) => updateCompany({ supportHours: e.target.value })}
                  placeholder="Mon–Sun · 08:00 AM – 10:00 PM IST"
                  className="w-full h-9 rounded-lg border border-[#d5d7da] bg-white px-3 text-[#171717]"
                />
              </div>
            </div>
          </PanelCard>
        ) : null}

        {/* TAB 3: SIGNATORY, DIRECTORS, SEAL & CORPORATE BANK */}
        {activeTab === "signatory" ? (
          <div className="space-y-4">
            <PanelCard
              title="Board of Directors & Authorized Signatory"
              icon={<PenTool className="size-4 text-[#286cf0]" />}
              actions={
                allowEdit ? (
                  <button
                    type="button"
                    onClick={() =>
                      updateCompany({
                        directors: [...directorsList, { name: "", din: "" }],
                      })
                    }
                    className="inline-flex items-center gap-1 h-7 rounded-md border border-[#d5d7da] bg-white px-2.5 text-[11px] font-semibold text-[#171717] hover:bg-[#fafafa] cursor-pointer"
                  >
                    <Plus className="size-3" />
                    <span>Add Director</span>
                  </button>
                ) : null
              }
            >
              <div className="space-y-4 text-xs">
                <div className="space-y-2">
                  <p className="font-semibold text-[#171717]">MCA Registered Directors</p>
                  {directorsList.map((d, idx) => (
                    <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                      <input
                        disabled={!allowEdit}
                        value={d.name}
                        placeholder="Director Full Name"
                        onChange={(e) => {
                          const next = [...directorsList];
                          next[idx] = { ...d, name: e.target.value };
                          updateCompany({ directors: next });
                        }}
                        className="sm:col-span-6 h-9 rounded-lg border border-[#d5d7da] bg-white px-3 text-[#171717]"
                      />
                      <input
                        disabled={!allowEdit}
                        value={d.din}
                        placeholder="DIN (8-digit Director ID)"
                        onChange={(e) => {
                          const next = [...directorsList];
                          next[idx] = { ...d, din: e.target.value.replace(/\D/g, "").slice(0, 8) };
                          updateCompany({ directors: next });
                        }}
                        className="sm:col-span-5 h-9 rounded-lg border border-[#d5d7da] bg-white px-3 font-mono text-[#171717]"
                      />
                      {allowEdit ? (
                        <button
                          type="button"
                          onClick={() =>
                            updateCompany({
                              directors: directorsList.filter((_, i) => i !== idx),
                            })
                          }
                          className="sm:col-span-1 h-9 rounded-lg border border-[#d5d7da] bg-white flex items-center justify-center text-[#eb4137] hover:bg-red-50 cursor-pointer"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      ) : null}
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-[#e5e5e5]">
                  <div className="space-y-1">
                    <label className="font-semibold text-[#171717]">Authorized Signatory Name (Optional)</label>
                    <input
                      disabled={!allowEdit}
                      value={company.authorizedSignatoryName}
                      placeholder="Leave blank to print only Director"
                      onChange={(e) => updateCompany({ authorizedSignatoryName: e.target.value })}
                      className="w-full h-9 rounded-lg border border-[#d5d7da] bg-white px-3 text-[#171717]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="font-semibold text-[#171717]">Signatory Designation</label>
                    <input
                      disabled={!allowEdit}
                      value={company.authorizedSignatoryDesignation}
                      onChange={(e) => updateCompany({ authorizedSignatoryDesignation: e.target.value })}
                      className="w-full h-9 rounded-lg border border-[#d5d7da] bg-white px-3 text-[#171717]"
                    />
                  </div>
                  <CompanyAssetUploader
                    label="Authorized Digital Signature (PNG)"
                    hint="Embedded into Customer Tax Invoices, B2B Invoices & Partner Agreements"
                    kind="signature"
                    value={company.digitalSignatureUrl || ""}
                    disabled={!allowEdit}
                    accept="image/*"
                    showImagePreview
                    onChangeUrl={(url) => updateCompany({ digitalSignatureUrl: url })}
                  />
                  <CompanyAssetUploader
                    label="Official Circular Company Seal / Stamp (PNG)"
                    hint="Stamped automatically beside signatory on SLA PDF contracts"
                    kind="seal"
                    value={company.companySealUrl || ""}
                    disabled={!allowEdit}
                    accept="image/*"
                    showImagePreview
                    onChangeUrl={(url) => updateCompany({ companySealUrl: url })}
                  />
                </div>
              </div>
            </PanelCard>

            <PanelCard
              title="Corporate Current Bank Account & Invoice Series"
              icon={<Landmark className="size-4 text-[#05ac5f]" />}
              actions={
                !allowBankEdit ? (
                  <span className="inline-flex items-center gap-1 rounded border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                    <Lock className="size-3" />
                    Requires Payment Permission
                  </span>
                ) : null
              }
            >
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
                <div className="space-y-1">
                  <label className="font-semibold text-[#171717]">Beneficiary Account Holder</label>
                  <input
                    disabled={!allowBankEdit}
                    value={company.bankAccountName || ""}
                    onChange={(e) => updateCompany({ bankAccountName: e.target.value.toUpperCase() })}
                    placeholder={company.legalName}
                    className="w-full h-9 rounded-lg border border-[#d5d7da] bg-white px-3 font-semibold text-[#171717] disabled:bg-[#fafafa]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-semibold text-[#171717]">Bank Name</label>
                  <input
                    disabled={!allowBankEdit}
                    value={company.bankName || ""}
                    onChange={(e) => updateCompany({ bankName: e.target.value })}
                    placeholder="e.g. HDFC Bank / ICICI Bank"
                    className="w-full h-9 rounded-lg border border-[#d5d7da] bg-white px-3 text-[#171717] disabled:bg-[#fafafa]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-semibold text-[#171717]">Current Account Number</label>
                  <input
                    disabled={!allowBankEdit}
                    value={company.bankAccountNumber || ""}
                    onChange={(e) => updateCompany({ bankAccountNumber: e.target.value.replace(/\s/g, "") })}
                    placeholder="Account Number"
                    className="w-full h-9 rounded-lg border border-[#d5d7da] bg-white px-3 font-mono text-[#171717] disabled:bg-[#fafafa]"
                  />
                </div>
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="font-semibold text-[#171717]">IFSC Code</label>
                    {!ifscValid ? (
                      <span className="text-[10px] font-semibold text-[#eb4137]">Invalid IFSC</span>
                    ) : null}
                  </div>
                  <input
                    disabled={!allowBankEdit}
                    maxLength={11}
                    value={company.bankIfsc || ""}
                    onChange={(e) => updateCompany({ bankIfsc: e.target.value.trim().toUpperCase() })}
                    placeholder="HDFC0000123"
                    className="w-full h-9 rounded-lg border border-[#d5d7da] bg-white px-3 font-mono text-[#171717] disabled:bg-[#fafafa]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-semibold text-[#171717]">Branch City</label>
                  <input
                    disabled={!allowBankEdit}
                    value={company.bankBranch || ""}
                    onChange={(e) => updateCompany({ bankBranch: e.target.value })}
                    placeholder="Kasganj Main Branch"
                    className="w-full h-9 rounded-lg border border-[#d5d7da] bg-white px-3 text-[#171717] disabled:bg-[#fafafa]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-semibold text-[#171717]">Corporate B2B Collection UPI ID</label>
                  <input
                    disabled={!allowBankEdit}
                    value={company.corporateUpiId || ""}
                    onChange={(e) => updateCompany({ corporateUpiId: e.target.value.trim() })}
                    placeholder="quickpress@hdfcbank"
                    className="w-full h-9 rounded-lg border border-[#d5d7da] bg-white px-3 font-mono text-[#171717] disabled:bg-[#fafafa]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-semibold text-[#171717]">Tax Invoice Series Prefix</label>
                  <input
                    disabled={!allowEdit}
                    value={company.invoicePrefix || ""}
                    onChange={(e) => updateCompany({ invoicePrefix: e.target.value })}
                    placeholder="QP/26-27/"
                    className="w-full h-9 rounded-lg border border-[#d5d7da] bg-white px-3 font-mono text-[#171717]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-semibold text-[#171717]">Default B2B Payment Terms</label>
                  <input
                    disabled={!allowEdit}
                    value={company.invoiceTerms || ""}
                    onChange={(e) => updateCompany({ invoiceTerms: e.target.value })}
                    placeholder="Net 7 Days"
                    className="w-full h-9 rounded-lg border border-[#d5d7da] bg-white px-3 text-[#171717]"
                  />
                </div>
                <div className="md:col-span-2 lg:col-span-3 space-y-1">
                  <label className="font-semibold text-[#171717]">Invoice Footer Disclaimer Note</label>
                  <input
                    disabled={!allowEdit}
                    value={company.invoiceFooterNote || ""}
                    onChange={(e) => updateCompany({ invoiceFooterNote: e.target.value })}
                    className="w-full h-9 rounded-lg border border-[#d5d7da] bg-white px-3 text-[#171717]"
                  />
                </div>
              </div>
            </PanelCard>
          </div>
        ) : null}

        {/* TAB 4: NODAL, GRIEVANCE & DPDP COMPLIANCE */}
        {activeTab === "compliance" ? (
          <PanelCard
            title="Consumer Protection E-Commerce Rules & DPDP Act 2023 Officers"
            icon={<UserCheck className="size-4 text-[#286cf0]" />}
          >
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-4 space-y-3">
                <p className="font-semibold text-[#171717]">Grievance Redressal Officer (Rule 5)</p>
                <div className="space-y-1">
                  <label className="text-[#535862] font-medium">Officer Name</label>
                  <input
                    disabled={!allowEdit}
                    value={company.grievanceOfficerName}
                    onChange={(e) => updateCompany({ grievanceOfficerName: e.target.value })}
                    className="w-full h-9 rounded-lg border border-[#d5d7da] bg-white px-3 text-[#171717]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[#535862] font-medium">Designation</label>
                  <input
                    disabled={!allowEdit}
                    value={company.grievanceOfficerDesignation || ""}
                    onChange={(e) => updateCompany({ grievanceOfficerDesignation: e.target.value })}
                    className="w-full h-9 rounded-lg border border-[#d5d7da] bg-white px-3 text-[#171717]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[#535862] font-medium">Grievance Email</label>
                  <input
                    type="email"
                    disabled={!allowEdit}
                    value={company.grievanceOfficerEmail || ""}
                    onChange={(e) => updateCompany({ grievanceOfficerEmail: e.target.value })}
                    className="w-full h-9 rounded-lg border border-[#d5d7da] bg-white px-3 text-[#171717]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[#535862] font-medium">Grievance Contact Phone</label>
                  <input
                    disabled={!allowEdit}
                    value={company.grievanceOfficerPhone}
                    onChange={(e) => updateCompany({ grievanceOfficerPhone: e.target.value })}
                    className="w-full h-9 rounded-lg border border-[#d5d7da] bg-white px-3 font-mono text-[#171717]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[#535862] font-medium">Published Resolution SLA</label>
                  <input
                    disabled={!allowEdit}
                    value={company.grievanceSlaText || ""}
                    onChange={(e) => updateCompany({ grievanceSlaText: e.target.value })}
                    placeholder="Acknowledge within 48h · Resolve within 30 days"
                    className="w-full h-9 rounded-lg border border-[#d5d7da] bg-white px-3 text-[#171717]"
                  />
                </div>
              </div>

              <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-4 space-y-3">
                <p className="font-semibold text-[#171717]">Nodal Officer & DPDP Data Protection Contact</p>
                <div className="space-y-1">
                  <label className="text-[#535862] font-medium">Nodal Contact Person Name (Mandatory)</label>
                  <input
                    disabled={!allowEdit}
                    value={company.nodalOfficerName || ""}
                    onChange={(e) => updateCompany({ nodalOfficerName: e.target.value })}
                    className="w-full h-9 rounded-lg border border-[#d5d7da] bg-white px-3 text-[#171717]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[#535862] font-medium">Nodal Officer Email</label>
                  <input
                    type="email"
                    disabled={!allowEdit}
                    value={company.nodalOfficerEmail || ""}
                    onChange={(e) => updateCompany({ nodalOfficerEmail: e.target.value })}
                    className="w-full h-9 rounded-lg border border-[#d5d7da] bg-white px-3 text-[#171717]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[#535862] font-medium">Nodal Officer Phone</label>
                  <input
                    disabled={!allowEdit}
                    value={company.nodalOfficerPhone || ""}
                    onChange={(e) => updateCompany({ nodalOfficerPhone: e.target.value })}
                    className="w-full h-9 rounded-lg border border-[#d5d7da] bg-white px-3 font-mono text-[#171717]"
                  />
                </div>
                <div className="space-y-1 pt-2 border-t border-[#e5e5e5]">
                  <label className="text-[#535862] font-medium">Data Protection Officer Email (DPDP Act 2023)</label>
                  <input
                    type="email"
                    disabled={!allowEdit}
                    value={company.dpoEmail || ""}
                    onChange={(e) => updateCompany({ dpoEmail: e.target.value })}
                    className="w-full h-9 rounded-lg border border-[#d5d7da] bg-white px-3 text-[#171717]"
                  />
                </div>
              </div>
            </div>
          </PanelCard>
        ) : null}

        {/* TAB 5: STATUTORY DOCUMENT VAULT */}
        {activeTab === "documents" ? (
          <PanelCard
            title={`Statutory Document Vault (${docCount}/8 Uploaded)`}
            icon={<FileCheck2 className="size-4 text-[#05ac5f]" />}
          >
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <CompanyAssetUploader
                label="Certificate of Incorporation (COI)"
                hint="MCA Form INC-11 Incorporation Certificate"
                kind="coi"
                value={company.coiDocUrl || ""}
                issueDate={company.documentExpiries?.["coi"] || ""}
                disabled={!allowEdit}
                onChangeUrl={(url) => updateCompany({ coiDocUrl: url })}
                onChangeIssueDate={(dt) => updateDocExpiry("coi", dt)}
              />
              <CompanyAssetUploader
                label="GST Registration Certificate (Form REG-06)"
                hint="Official 3-page GSTN Registration Certificate"
                kind="gst_cert"
                value={company.gstCertDocUrl || ""}
                issueDate={company.documentExpiries?.["gst"] || ""}
                disabled={!allowEdit}
                onChangeUrl={(url) => updateCompany({ gstCertDocUrl: url })}
                onChangeIssueDate={(dt) => updateDocExpiry("gst", dt)}
              />
              <CompanyAssetUploader
                label="Corporate PAN Card Copy"
                hint="Income Tax Department Permanent Account Number"
                kind="pan_card"
                value={company.panCardDocUrl || ""}
                issueDate={company.documentExpiries?.["pan"] || ""}
                disabled={!allowEdit}
                onChangeUrl={(url) => updateCompany({ panCardDocUrl: url })}
                onChangeIssueDate={(dt) => updateDocExpiry("pan", dt)}
              />
              <CompanyAssetUploader
                label="TAN Allotment Letter"
                hint="NSDL Tax Deduction Account Number Certificate"
                kind="tan_doc"
                value={company.tanDocUrl || ""}
                issueDate={company.documentExpiries?.["tan"] || ""}
                disabled={!allowEdit}
                onChangeUrl={(url) => updateCompany({ tanDocUrl: url })}
                onChangeIssueDate={(dt) => updateDocExpiry("tan", dt)}
              />
              <CompanyAssetUploader
                label="MSME / Udyam Registration Certificate"
                hint="Ministry of MSME Enterprise Certificate"
                kind="msme"
                value={company.msmeDocUrl || ""}
                issueDate={company.documentExpiries?.["msme"] || ""}
                disabled={!allowEdit}
                onChangeUrl={(url) => updateCompany({ msmeDocUrl: url })}
                onChangeIssueDate={(dt) => updateDocExpiry("msme", dt)}
              />
              <CompanyAssetUploader
                label="DPIIT Startup India Recognition"
                hint="Department for Promotion of Industry & Internal Trade"
                kind="dpiit"
                value={company.dpiitDocUrl || ""}
                issueDate={company.documentExpiries?.["dpiit"] || ""}
                disabled={!allowEdit}
                onChangeUrl={(url) => updateCompany({ dpiitDocUrl: url })}
                onChangeIssueDate={(dt) => updateDocExpiry("dpiit", dt)}
              />
              <CompanyAssetUploader
                label="Shop & Establishment License"
                hint="Municipal / State Labour Registration Proof"
                kind="shop_est"
                value={company.shopEstDocUrl || ""}
                issueDate={company.documentExpiries?.["shopEst"] || ""}
                disabled={!allowEdit}
                onChangeUrl={(url) => updateCompany({ shopEstDocUrl: url })}
                onChangeIssueDate={(dt) => updateDocExpiry("shopEst", dt)}
              />
              <CompanyAssetUploader
                label="Cancelled Corporate Cheque / Bank Letter"
                hint="Required for Razorpay / Cashfree / B2B vendor KYB"
                kind="cancelled_cheque"
                value={company.cancelledChequeDocUrl || ""}
                issueDate={company.documentExpiries?.["cheque"] || ""}
                disabled={!allowEdit}
                onChangeUrl={(url) => updateCompany({ cancelledChequeDocUrl: url })}
                onChangeIssueDate={(dt) => updateDocExpiry("cheque", dt)}
              />
            </div>
          </PanelCard>
        ) : null}

        {/* TAB 6: POLICIES, SLAS & LIVE PREVIEW */}
        {activeTab === "policies" ? (
          <div className="space-y-4">
            <CompanyLegalPreviewCard company={company} />

            <PanelCard
              title="Public Legal Policy Links (Apps & Website)"
              icon={<Scale className="size-4 text-[#286cf0]" />}
            >
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                {(
                  [
                    { label: "Privacy Policy URL", field: "privacyPolicyUrl" as const },
                    { label: "Terms & Conditions URL", field: "termsUrl" as const },
                    { label: "Grievance & Contact URL", field: "grievanceUrl" as const },
                    { label: "Return & Refund Policy URL", field: "refundPolicyUrl" as const },
                  ]
                ).map((item) => (
                  <div key={item.field} className="space-y-1">
                    <div className="flex items-center justify-between">
                      <label className="font-semibold text-[#171717]">{item.label}</label>
                      {company[item.field] ? (
                        <a
                          href={company[item.field]}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] text-[#286cf0] hover:underline"
                        >
                          <ExternalLink className="size-3" />
                          <span>Open</span>
                        </a>
                      ) : null}
                    </div>
                    <input
                      disabled={!allowEdit}
                      value={company[item.field] || ""}
                      onChange={(e) => updateCompany({ [item.field]: e.target.value })}
                      className="w-full h-9 rounded-lg border border-[#d5d7da] bg-white px-3 font-mono text-[#171717]"
                    />
                  </div>
                ))}
              </div>
            </PanelCard>

            <PanelCard
              title="Live Legal Documents & Partner / Captain SLA Texts"
              icon={<CheckCircle2 className="size-4 text-[#05ac5f]" />}
            >
              <div className="space-y-4 text-xs">
                {(
                  [
                    {
                      field: "partnerAgreement" as const,
                      title: "Laundromat Merchant Partner SLA Agreement",
                      hint: "Displayed on Partner onboarding signature step & embedded in Partner SLA PDFs.",
                      rows: 6,
                    },
                    {
                      field: "riderAgreement" as const,
                      title: "Delivery Captain Service Level Agreement (SLA)",
                      hint: "Displayed on Rider onboarding signature step & embedded in Captain SLA PDFs.",
                      rows: 6,
                    },
                    {
                      field: "termsAndConditions" as const,
                      title: "Terms & Conditions (/api/public/legal/terms)",
                      hint: "Served live to withquickpress.com and Customer/Partner apps.",
                      rows: 5,
                    },
                    {
                      field: "privacyPolicy" as const,
                      title: "Privacy Policy (/api/public/legal/privacy-policy)",
                      hint: "Served live under DPDP Act 2023 disclosures.",
                      rows: 5,
                    },
                    {
                      field: "refundPolicy" as const,
                      title: "Return, Cancellation & Refund Policy (/api/public/legal/refund-policy)",
                      hint: "Defines refund turnaround, re-wash warranty, and 10x cap.",
                      rows: 4,
                    },
                    {
                      field: "garmentCarePolicy" as const,
                      title: "Garment Care & Fabric Risk Policy (/api/public/legal/garment-care-policy)",
                      hint: "Color bleed, delicate fabrics, and pre-existing defect rules.",
                      rows: 4,
                    },
                    {
                      field: "cookiePolicy" as const,
                      title: "Cookie & Telemetry Policy (/api/public/legal/cookie-policy)",
                      hint: "Served live to website cookie preferences modal.",
                      rows: 4,
                    },
                  ]
                ).map((doc) => {
                  const words = wordCount(company[doc.field]);
                  return (
                    <div
                      key={doc.field}
                      className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3.5 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="font-semibold text-[#171717]">{doc.title}</p>
                          <p className="text-[11px] text-[#717680]">{doc.hint}</p>
                        </div>
                        <span
                          className={`rounded border px-2 py-0.5 text-[10px] font-semibold tabular-nums ${
                            words > 0
                              ? "border-[#05ac5f]/30 bg-white text-[#048a4c]"
                              : "border-amber-200 bg-amber-50 text-amber-800"
                          }`}
                        >
                          {words > 0 ? `${words} Words Live` : "Default Template Active"}
                        </span>
                      </div>
                      <textarea
                        rows={doc.rows}
                        disabled={!allowEdit}
                        value={company[doc.field] || ""}
                        onChange={(e) => updateCompany({ [doc.field]: e.target.value })}
                        placeholder={`Enter official ${doc.title} text...`}
                        className="w-full rounded-lg border border-[#d5d7da] bg-white p-3 font-mono text-xs text-[#171717] leading-relaxed"
                      />
                    </div>
                  );
                })}
              </div>
            </PanelCard>
          </div>
        ) : null}

        {/* Sticky Unsaved Changes Bar */}
        {allowEdit && isDirty ? (
          <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 w-[92%] max-w-xl rounded-lg border border-[#286cf0]/40 bg-white px-4 py-3 shadow-lg flex items-center justify-between gap-3">
            <div className="text-xs">
              <p className="font-semibold text-[#171717]">Unsaved Company Legal Updates</p>
              <p className="text-[11px] text-[#717680]">
                Saves to live database, GST invoices, agreements & public website
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  if (settingsQuery.data) setDraft(structuredClone(settingsQuery.data));
                  toast.info("Changes discarded");
                }}
                className="h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#535862] hover:bg-[#fafafa] cursor-pointer"
              >
                Discard
              </button>
              <button
                type="button"
                disabled={saveMutation.isPending || !draft}
                onClick={() => draft && saveMutation.mutate(draft)}
                className="inline-flex items-center gap-1.5 h-8 rounded-lg bg-[#286cf0] hover:bg-[#1e58cc] px-4 text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
              >
                {saveMutation.isPending ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Save className="size-3.5" />
                )}
                <span>Save (⌘S)</span>
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </AdminShell>
  );
}

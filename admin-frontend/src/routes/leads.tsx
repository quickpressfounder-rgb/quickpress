import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import {
  Inbox,
  Search,
  RefreshCw,
  Phone,
  Mail,
  MapPin,
  Download,
  ArrowLeft,
  ArrowRight,
  Trash2,
  ShieldCheck,
  Cookie,
  Calendar,
  FileText,
  CheckCircle2,
  Building2,
  Truck,
  Briefcase,
  TrendingUp,
  ShieldAlert,
  HelpCircle,
  MessageCircle,
  Copy,
  ExternalLink,
} from "lucide-react";
import { toast } from "sonner";

import { AdminShell } from "../components/AdminShell";
import { KpiCard, SectionCard, StatusPill } from "../components/AdminUI";
import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import { adminHead } from "../lib/head";
import { requireAdminSession } from "../lib/require-admin-session";
import {
  fetchUnifiedAdminLeads,
  fetchAdminCookieConsents,
  updateAdminLead,
  deleteAdminLead,
  type LeadCategoryId,
  type UnifiedLeadRecord,
} from "../api/leads";

export const Route = createFileRoute("/leads")({
  beforeLoad: requireAdminSession,
  ssr: false,
  head: () =>
    adminHead(
      "Website Leads & Cookie Consent",
      "Category-wise directory of every website onboarding, B2B, career, investor, support, and fraud form submission plus DPDP cookie consents."
    ),
  component: AdminLeadsScreen,
});

const CATEGORY_META: Array<{
  id: LeadCategoryId;
  label: string;
  badgeClass: string;
}> = [
  { id: "all", label: "All Forms", badgeClass: "bg-zinc-100 text-zinc-900 border-zinc-200" },
  { id: "contact_support", label: "Contact & Support", badgeClass: "bg-sky-50 text-sky-900 border-sky-200" },
  { id: "partner_onboarding", label: "Partner Onboarding", badgeClass: "bg-emerald-50 text-emerald-900 border-emerald-200" },
  { id: "rider_onboarding", label: "Captain / Rider", badgeClass: "bg-amber-50 text-amber-950 border-amber-200" },
  { id: "b2b", label: "B2B Enterprise", badgeClass: "bg-indigo-50 text-indigo-900 border-indigo-200" },
  { id: "careers", label: "Careers & Jobs", badgeClass: "bg-violet-50 text-violet-900 border-violet-200" },
  { id: "investor", label: "Investor Relations", badgeClass: "bg-teal-50 text-teal-900 border-teal-200" },
  { id: "consultation", label: "Consultations", badgeClass: "bg-emerald-50 text-emerald-950 border-emerald-300" },
  { id: "fraud_report", label: "Fraud Reports", badgeClass: "bg-rose-50 text-rose-900 border-rose-200" },
  { id: "waitlist", label: "Area Waitlist", badgeClass: "bg-orange-50 text-orange-900 border-orange-200" },
  { id: "app_download", label: "App Link Requests", badgeClass: "bg-zinc-100 text-zinc-800 border-zinc-200" },
];

const STATUS_OPTIONS = [
  "new",
  "new_inquiry",
  "pending",
  "received",
  "sent",
  "in_review",
  "contacted",
  "trial_scheduled",
  "contract_active",
  "converted",
  "resolved",
  "closed",
  "dismissed",
];

function formatDateTime(value?: string) {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getCategoryStyle(categoryId: string) {
  return CATEGORY_META.find((item) => item.id === categoryId)?.badgeClass || "bg-zinc-100 text-zinc-800 border-zinc-200";
}

function getCategoryIcon(categoryId: string) {
  switch (categoryId) {
    case "partner_onboarding":
      return <Building2 className="size-3.5" />;
    case "rider_onboarding":
      return <Truck className="size-3.5" />;
    case "b2b":
      return <Briefcase className="size-3.5" />;
    case "investor":
      return <TrendingUp className="size-3.5" />;
    case "fraud_report":
      return <ShieldAlert className="size-3.5" />;
    case "careers":
      return <FileText className="size-3.5" />;
    default:
      return <HelpCircle className="size-3.5" />;
  }
}

function escapeCsvCell(value: unknown): string {
  const s = String(value ?? "").replace(/"/g, '""');
  return `"${s}"`;
}

function formatFieldLabel(key: string): string {
  const map: Record<string, string> = {
    fullName: "Full Name",
    phone: "Phone Number",
    email: "Email Address",
    city: "City / PIN",
    inquiryType: "Inquiry Type",
    orderId: "Order ID",
    businessName: "Business Name",
    contactName: "Contact Person",
    designation: "Designation",
    unitsCount: "Units / Rooms",
    dailyVolume: "Daily Volume",
    frequency: "Pickup Frequency",
    sla: "Preferred SLA",
    billingModel: "Billing Model",
    creditTerms: "Credit Terms",
    trialRequested: "Sample Wash Trial",
    trialDate: "Preferred Trial Date",
    gstin: "GSTIN",
    pan: "PAN",
    address: "Street Address",
    pincode: "PIN Code",
    whatsapp: "WhatsApp Number",
    scamCategory: "Incident Category",
    suspectInfo: "Suspect / Channel",
    incidentDate: "Incident Date",
    reporterName: "Reporter Name",
    reporterPhone: "Reporter Phone",
    reporterEmail: "Reporter Email",
    applicantName: "Candidate Name",
    applicantPhone: "Candidate Phone",
    applicantEmail: "Candidate Email",
    roleTitle: "Applied Role",
    department: "Department",
    experience: "Experience",
    portfolioLink: "Portfolio / LinkedIn",
    resumeUrl: "Resume / CV Link",
    sourcePage: "Submitted From",
    isConsultation: "Callback Requested",
    consentAccepted: "DPDP Consent",
    status: "Status",
  };
  if (map[key]) return map[key];
  return key
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function toWhatsAppUrl(rawPhone: string, prefillText: string): string | null {
  const digits = (rawPhone || "").replace(/\D/g, "");
  if (digits.length < 10) return null;
  const intlDigits = digits.length === 10 ? `91${digits}` : digits;
  return `https://wa.me/${intlDigits}?text=${encodeURIComponent(prefillText)}`;
}

function toTelUri(rawPhone: string): string | null {
  const clean = (rawPhone || "").replace(/[^\d+]/g, "");
  return clean.length >= 7 ? `tel:${clean}` : null;
}

interface ParsedLeadDetails {
  fields: Array<{ label: string; value: string; isLink?: boolean }>;
  freeTextMessage: string;
  previewSummary: string;
}

function parseLeadDetails(lead: UnifiedLeadRecord): ParsedLeadDetails {
  const fields: Array<{ label: string; value: string; isLink?: boolean }> = [];
  const seenLabels = new Set<string>();

  const pushField = (label: string, val: unknown) => {
    if (val === null || val === undefined) return;
    const str = Array.isArray(val)
      ? val.map(String).filter(Boolean).join(", ")
      : typeof val === "boolean"
      ? val
        ? "Yes"
        : "No"
      : String(val).trim();
    if (!str) return;
    const normLabel = label.trim().toLowerCase();
    if (seenLabels.has(normLabel)) return;
    seenLabels.add(normLabel);
    fields.push({
      label: label.trim(),
      value: str,
      isLink: /^https?:\/\//i.test(str),
    });
  };

  const raw = lead.rawData || {};
  const detailsText = String(raw["details"] ?? lead.subject ?? "").trim();
  const messageText = String(raw["message"] ?? lead.message ?? "").trim();

  // Extract structured "Key: Value | Key2: Value2" pairs automatically
  const parsePipePairs = (text: string): boolean => {
    if (!text.includes("|") || !text.includes(":")) return false;
    const parts = text.split("|").map((p) => p.trim()).filter(Boolean);
    let parsedAny = false;
    for (const part of parts) {
      const colonIdx = part.indexOf(":");
      if (colonIdx > 0 && colonIdx < 42) {
        const k = part.slice(0, colonIdx).trim();
        const v = part.slice(colonIdx + 1).trim();
        if (k && v) {
          pushField(k, v);
          parsedAny = true;
        }
      }
    }
    return parsedAny;
  };

  const detailsWasStructured = parsePipePairs(detailsText);
  const messageWasStructured =
    messageText === detailsText ? detailsWasStructured : parsePipePairs(messageText);

  // Pull remaining relevant form fields cleanly (excluding noisy duplicates & internal timestamps)
  const skipRawKeys = new Set([
    "_id",
    "id",
    "b2bId",
    "details",
    "message",
    "description",
    "applicantNote",
    "specialNotes",
    "evidenceUrl",
    "passwordHash",
    "contract",
    "contactLogs",
    "adminNotes",
    "createdAt",
    "updatedAt",
    "updatedBy",
    "fullName",
    "reporterName",
    "applicantName",
    "phone",
    "reporterPhone",
    "applicantPhone",
    "email",
    "reporterEmail",
    "applicantEmail",
    "city",
    "status",
    "sourceCollection",
    "consentAccepted",
    "isConsultation",
    "accountManager",
    "assignedHubId",
    "assignedHubName",
    "currentBalance",
    "totalOrdersCount",
    "totalVolumeKg",
  ]);

  for (const [k, v] of Object.entries(raw)) {
    if (skipRawKeys.has(k)) continue;
    pushField(formatFieldLabel(k), v);
  }

  // Determine clean free-form message text (never repeat structured pipe details!)
  let freeTextMessage = "";
  const candidateNotes = [
    String(raw["description"] ?? "").trim(),
    String(raw["applicantNote"] ?? "").trim(),
    String(raw["specialNotes"] ?? "").trim(),
    !messageWasStructured ? messageText : "",
    !detailsWasStructured && detailsText !== messageText ? detailsText : "",
  ].filter(Boolean);

  if (candidateNotes.length > 0) {
    freeTextMessage = candidateNotes[0] || "";
  }

  const previewSummary =
    freeTextMessage ||
    fields
      .slice(0, 3)
      .map((f) => `${f.label}: ${f.value}`)
      .join(" • ") ||
    lead.subject ||
    "—";

  return { fields, freeTextMessage, previewSummary };
}

function AdminLeadsScreen() {
  const queryClient = useQueryClient();
  const [activeView, setActiveView] = useState<"leads" | "cookies">("leads");
  const [selectedCategory, setSelectedCategory] = useState<LeadCategoryId>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [activeLead, setActiveLead] = useState<UnifiedLeadRecord | null>(null);
  const [editStatus, setEditStatus] = useState<string>("new");
  const [editNotes, setEditNotes] = useState<string>("");
  const [isSaving, setIsSaving] = useState<boolean>(false);

  const {
    data: leadsData,
    isLoading: leadsLoading,
    isFetching: leadsFetching,
    isError: leadsError,
    error: leadsErrorObj,
    refetch: refetchLeads,
  } = useQuery({
    queryKey: ["admin", "unified-leads", selectedCategory, statusFilter, searchQuery],
    queryFn: () =>
      fetchUnifiedAdminLeads({
        category: selectedCategory,
        status: statusFilter,
        search: searchQuery,
      }),
    refetchInterval: 30000,
  });

  const {
    data: cookieData,
    isLoading: cookiesLoading,
    isFetching: cookiesFetching,
    isError: cookiesError,
    error: cookiesErrorObj,
    refetch: refetchCookies,
  } = useQuery({
    queryKey: ["admin", "cookie-consents"],
    queryFn: fetchAdminCookieConsents,
    refetchInterval: 60000,
  });

  const leads = leadsData?.leads || [];
  const categoryCounts = leadsData?.categoryCounts || {};
  const totalLeadsCount = leadsData?.total || 0;
  const cookieSummary = cookieData?.summary || {
    total: 0,
    acceptedAll: 0,
    rejectedNonEssential: 0,
    customPreferences: 0,
    analyticsOptInRate: 0,
  };
  const cookieConsents = cookieData?.consents || [];

  const pendingLeadsCount = useMemo(
    () =>
      leads.filter((item) =>
        ["new", "pending", "received", "new_inquiry"].includes((item.status || "").toLowerCase())
      ).length,
    [leads]
  );

  const openLeadDetail = (lead: UnifiedLeadRecord) => {
    setActiveLead(lead);
    setEditStatus(lead.status || "new");
    setEditNotes(lead.adminNotes || "");
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const handleSaveLeadUpdate = async () => {
    if (!activeLead) return;
    setIsSaving(true);
    try {
      await updateAdminLead(activeLead.sourceCollection, activeLead.id, {
        status: editStatus,
        adminNotes: editNotes,
      });
      toast.success(`Lead ${activeLead.id} updated`);
      await queryClient.invalidateQueries({ queryKey: ["admin", "unified-leads"] });
      setActiveLead((prev) =>
        prev ? { ...prev, status: editStatus, adminNotes: editNotes, updatedAt: new Date().toISOString() } : null
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update lead");
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteLead = async (lead: UnifiedLeadRecord) => {
    if (!window.confirm(`Delete submission ${lead.id} (${lead.fullName})?`)) return;
    try {
      await deleteAdminLead(lead.sourceCollection, lead.id);
      toast.success(`Removed lead ${lead.id}`);
      if (activeLead?.id === lead.id) setActiveLead(null);
      await queryClient.invalidateQueries({ queryKey: ["admin", "unified-leads"] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete lead");
    }
  };

  const handleExportCsv = () => {
    if (leads.length === 0) {
      toast.info("No leads available in current filter to export.");
      return;
    }
    const headers = [
      "Lead ID",
      "Category",
      "Sub Category",
      "Full Name",
      "Phone",
      "Email",
      "City / Info",
      "Subject",
      "Message",
      "Consultation Requested",
      "Consent Accepted",
      "Status",
      "Source Collection",
      "Submitted At",
    ];
    const lines = [
      headers.map(escapeCsvCell).join(","),
      ...leads.map((row) =>
        [
          row.id,
          row.categoryLabel,
          row.subCategory,
          row.fullName,
          row.phone,
          row.email,
          row.city,
          row.subject,
          row.message,
          row.isConsultation ? "Yes" : "No",
          row.consentAccepted ? "Yes" : "No",
          row.status,
          row.sourceCollection,
          row.createdAt,
        ]
          .map(escapeCsvCell)
          .join(",")
      ),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `quickpress-leads-${selectedCategory}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Exported ${leads.length} lead records.`);
  };

  const activeLeadParsed = useMemo(
    () => (activeLead ? parseLeadDetails(activeLead) : null),
    [activeLead]
  );

  // ─── Full In-Page Lead Detail View (No Popup!) ───────────────────────────────
  if (activeLead && activeLeadParsed) {
    const telHref = toTelUri(activeLead.phone);
    const whatsappText = `Hello ${activeLead.fullName}, QuickPress team reaching out regarding your ${activeLead.categoryLabel} request (${activeLead.id}).`;
    const waHref = toWhatsAppUrl(activeLead.phone, whatsappText);

    const activeIdx = leads.findIndex(
      (item) => item.id === activeLead.id && item.sourceCollection === activeLead.sourceCollection
    );
    const prevLead = activeIdx > 0 ? leads[activeIdx - 1] : null;
    const nextLead = activeIdx >= 0 && activeIdx < leads.length - 1 ? leads[activeIdx + 1] : null;

    return (
      <AdminShell
        title={activeLead.fullName}
        subtitle={`${activeLead.categoryLabel} • ${activeLead.id} • Submitted ${formatDateTime(activeLead.createdAt)}`}
      >
        <div className="space-y-6">
          {/* Top Navigation & Prev/Next Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setActiveLead(null)}
              className="gap-2 text-xs font-bold"
            >
              <ArrowLeft className="size-3.5" />
              Back to All Leads
            </Button>

            <div className="flex items-center gap-2">
              {prevLead && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => openLeadDetail(prevLead)}
                  className="gap-1.5 text-xs font-bold"
                >
                  <ArrowLeft className="size-3.5" />
                  Previous
                </Button>
              )}
              {nextLead && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => openLeadDetail(nextLead)}
                  className="gap-1.5 text-xs font-bold"
                >
                  Next
                  <ArrowRight className="size-3.5" />
                </Button>
              )}
            </div>
          </div>

          {/* Highlighted Contact & One-Click Call / WhatsApp Action Header */}
          <div className="rounded-2xl border border-zinc-200 bg-white p-5 sm:p-6 shadow-2xs space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold ${getCategoryStyle(
                      activeLead.category
                    )}`}
                  >
                    {getCategoryIcon(activeLead.category)}
                    {activeLead.categoryLabel}
                  </span>
                  <StatusPill status={activeLead.status} />
                  {activeLead.isConsultation ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200 px-3 py-1 text-xs font-bold text-amber-900">
                      Callback Requested
                    </span>
                  ) : null}
                  {activeLead.consentAccepted ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-xs font-semibold text-emerald-800">
                      <ShieldCheck className="size-3.5" />
                      Consent Verified
                    </span>
                  ) : null}
                </div>

                <h2 className="text-xl sm:text-2xl font-black tracking-tight text-zinc-950">
                  {activeLead.fullName}
                </h2>
                <p className="text-xs text-zinc-500">
                  Ticket <span className="font-mono font-bold text-zinc-800">{activeLead.id}</span> • Submitted on{" "}
                  {formatDateTime(activeLead.createdAt)}
                  {activeLead.city ? ` • Location: ${activeLead.city}` : ""}
                </p>
              </div>

              {/* Direct Call / WhatsApp / Email / Copy Buttons */}
              <div className="flex flex-wrap items-center gap-2.5">
                {telHref && (
                  <a
                    href={telHref}
                    className="inline-flex items-center gap-2 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] px-4 py-2.5 text-xs font-bold text-white transition-colors"
                  >
                    <Phone className="size-4" />
                    Call {activeLead.phone}
                  </a>
                )}
                {waHref && (
                  <a
                    href={waHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 rounded-xl bg-emerald-50 border border-emerald-300 hover:bg-emerald-100 px-4 py-2.5 text-xs font-bold text-emerald-900 transition-colors"
                  >
                    <MessageCircle className="size-4" />
                    WhatsApp Now
                  </a>
                )}
                {activeLead.email && (
                  <a
                    href={`mailto:${activeLead.email}?subject=${encodeURIComponent(
                      `QuickPress — Regarding ${activeLead.categoryLabel} (${activeLead.id})`
                    )}`}
                    className="inline-flex items-center gap-2 rounded-xl bg-white border border-zinc-300 hover:bg-zinc-50 px-4 py-2.5 text-xs font-bold text-zinc-900 transition-colors"
                  >
                    <Mail className="size-4" />
                    Email
                  </a>
                )}
                {activeLead.phone && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      navigator.clipboard?.writeText(activeLead.phone).then(() => toast.success("Phone number copied"));
                    }}
                    className="h-9 gap-1.5 text-xs font-bold"
                  >
                    <Copy className="size-3.5" />
                    Copy Phone
                  </Button>
                )}
              </div>
            </div>
          </div>

          {/* Two-Column Readable Workspace */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
            {/* Left 2 Columns: Clean Structured Information */}
            <div className="lg:col-span-2 space-y-6">
              {/* Submitter Primary Info Card */}
              <SectionCard
                title="Applicant &amp; Contact Information"
                description="Primary contact credentials captured from the submitted form."
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="p-3.5 rounded-xl bg-zinc-50 border border-zinc-200/80">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 block">
                      Name / Business
                    </span>
                    <span className="text-sm font-bold text-zinc-950 mt-1 block">{activeLead.fullName}</span>
                  </div>
                  <div className="p-3.5 rounded-xl bg-zinc-50 border border-zinc-200/80">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 block">
                      Phone Number
                    </span>
                    <span className="text-sm font-bold text-zinc-950 mt-1 block">
                      {activeLead.phone || "Not provided"}
                    </span>
                  </div>
                  <div className="p-3.5 rounded-xl bg-zinc-50 border border-zinc-200/80">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 block">
                      Email Address
                    </span>
                    <span className="text-sm font-semibold text-zinc-900 mt-1 block break-all">
                      {activeLead.email || "Not provided"}
                    </span>
                  </div>
                  <div className="p-3.5 rounded-xl bg-zinc-50 border border-zinc-200/80">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 block">
                      City / PIN / Info
                    </span>
                    <span className="text-sm font-semibold text-zinc-900 mt-1 block">
                      {activeLead.city || "Not specified"}
                    </span>
                  </div>
                </div>
              </SectionCard>

              {/* Clean Parsed Form Details Card */}
              {activeLeadParsed.fields.length > 0 && (
                <SectionCard
                  title="Form Details Breakdown"
                  description="All structured answers neatly separated for quick review."
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    {activeLeadParsed.fields.map((field) => (
                      <div
                        key={field.label}
                        className="p-3.5 rounded-xl bg-zinc-50/90 border border-zinc-200/80 space-y-1"
                      >
                        <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 block">
                          {field.label}
                        </span>
                        {field.isLink ? (
                          <a
                            href={field.value}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-sm font-bold text-emerald-700 hover:underline break-all"
                          >
                            <span>Open Link</span>
                            <ExternalLink className="size-3.5 shrink-0" />
                          </a>
                        ) : (
                          <span className="text-sm font-semibold text-zinc-950 block break-words">
                            {field.value}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                </SectionCard>
              )}

              {/* Free-Form Message / Description Card (Only when non-duplicate) */}
              {activeLeadParsed.freeTextMessage && (
                <SectionCard title="Message / Notes Written by Submitter">
                  <div className="rounded-xl bg-zinc-50 border border-zinc-200/80 p-4 text-sm text-zinc-900 whitespace-pre-wrap leading-relaxed">
                    {activeLeadParsed.freeTextMessage}
                  </div>
                </SectionCard>
              )}

              {/* Evidence Screenshot if Fraud Report */}
              {typeof activeLead.rawData?.["evidenceUrl"] === "string" && activeLead.rawData["evidenceUrl"] ? (
                <SectionCard title="Uploaded Fraud Evidence Screenshot">
                  <div className="rounded-2xl border border-rose-200 bg-rose-50/40 p-4">
                    <img
                      src={activeLead.rawData["evidenceUrl"]}
                      alt="Submitted evidence"
                      className="max-h-96 rounded-xl border border-zinc-200 object-contain bg-white"
                    />
                  </div>
                </SectionCard>
              ) : null}
            </div>

            {/* Right Column: Follow-Up Workflow & Metadata */}
            <div className="space-y-6">
              <SectionCard
                title="Status &amp; Ops Follow-Up"
                description="Update status and save internal call notes."
              >
                <div className="space-y-4">
                  <div>
                    <label className="block text-[11px] font-bold uppercase text-zinc-600 mb-1.5">
                      Lead Status
                    </label>
                    <select
                      value={editStatus}
                      onChange={(e) => setEditStatus(e.target.value)}
                      className="w-full h-10 rounded-xl border border-zinc-300 bg-white px-3 text-xs font-bold text-zinc-900"
                    >
                      {STATUS_OPTIONS.map((st) => (
                        <option key={st} value={st}>
                          {st.replace(/_/g, " ").toUpperCase()}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold uppercase text-zinc-600 mb-1.5">
                      Internal Call / Ops Notes
                    </label>
                    <textarea
                      rows={5}
                      value={editNotes}
                      onChange={(e) => setEditNotes(e.target.value)}
                      placeholder="Write summary of phone call, WhatsApp reply, verification status, or next follow-up..."
                      className="w-full rounded-xl border border-zinc-300 bg-white px-3.5 py-2.5 text-xs text-zinc-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 leading-relaxed"
                    />
                  </div>

                  <Button
                    type="button"
                    onClick={handleSaveLeadUpdate}
                    disabled={isSaving}
                    className="w-full bg-[#05AC5F] hover:bg-[#048A4C] text-white text-xs font-bold h-10"
                  >
                    {isSaving ? "Saving Update..." : "Save Status & Notes"}
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => handleDeleteLead(activeLead)}
                    className="w-full text-rose-600 hover:bg-rose-50 text-xs font-bold gap-1.5 h-9"
                  >
                    <Trash2 className="size-3.5" />
                    Delete Lead Permanently
                  </Button>
                </div>
              </SectionCard>

              <SectionCard title="Submission Metadata">
                <div className="space-y-2.5 text-xs">
                  <div className="flex justify-between py-1.5 border-b border-zinc-100">
                    <span className="text-zinc-500 font-medium">Ticket ID</span>
                    <span className="font-mono font-bold text-zinc-900">{activeLead.id}</span>
                  </div>
                  <div className="flex justify-between py-1.5 border-b border-zinc-100">
                    <span className="text-zinc-500 font-medium">Source Collection</span>
                    <span className="font-mono text-zinc-800">{activeLead.sourceCollection}</span>
                  </div>
                  <div className="flex justify-between py-1.5 border-b border-zinc-100">
                    <span className="text-zinc-500 font-medium">Form Source Page</span>
                    <span className="font-semibold text-zinc-800">
                      {String(activeLead.rawData?.["sourcePage"] || "website")}
                    </span>
                  </div>
                  <div className="flex justify-between py-1.5 border-b border-zinc-100">
                    <span className="text-zinc-500 font-medium">Created At</span>
                    <span className="text-zinc-800">{formatDateTime(activeLead.createdAt)}</span>
                  </div>
                  <div className="flex justify-between py-1.5">
                    <span className="text-zinc-500 font-medium">Last Updated</span>
                    <span className="text-zinc-800">{formatDateTime(activeLead.updatedAt)}</span>
                  </div>
                </div>
              </SectionCard>
            </div>
          </div>
        </div>
      </AdminShell>
    );
  }

  // ─── Category-Wise Leads Directory & Cookie Consents View ───────────────────
  return (
    <AdminShell
      title="Website Leads & Consent Desk"
      subtitle="All customer, partner, captain, B2B, career, investor, waitlist, and fraud form submissions organized by category — plus DPDP cookie consent audit logs."
    >
      <div className="space-y-6">
        {/* Top KPI Cards */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <KpiCard
            label="Total Form Submissions"
            value={String(totalLeadsCount)}
            icon={<Inbox className="size-4" />}
            hint="All website forms"
          />
          <KpiCard
            label="New / Awaiting Action"
            value={String(pendingLeadsCount)}
            icon={<HelpCircle className="size-4" />}
            hint="Visible view filter"
          />
          <KpiCard
            label="Partner + B2B + Rider"
            value={String(
              (categoryCounts["partner_onboarding"] || 0) +
                (categoryCounts["b2b"] || 0) +
                (categoryCounts["rider_onboarding"] || 0)
            )}
            icon={<Building2 className="size-4" />}
            hint="Supply & commercial"
          />
          <KpiCard
            label="Cookie Consents Logged"
            value={String(cookieSummary.total)}
            delta={`${cookieSummary.analyticsOptInRate}% Analytics`}
            positive
            icon={<Cookie className="size-4" />}
            hint="DPDP audit log"
          />
        </div>

        {/* View Toggle: Form Leads vs Cookie Consents */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-xl bg-zinc-100 p-1 border border-zinc-200">
            <button
              type="button"
              onClick={() => setActiveView("leads")}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-black transition-all cursor-pointer ${
                activeView === "leads"
                  ? "bg-white text-zinc-950 shadow-xs"
                  : "text-zinc-600 hover:text-zinc-900"
              }`}
            >
              <Inbox className="size-3.5" />
              Form Leads ({totalLeadsCount})
            </button>
            <button
              type="button"
              onClick={() => setActiveView("cookies")}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-black transition-all cursor-pointer ${
                activeView === "cookies"
                  ? "bg-white text-zinc-950 shadow-xs"
                  : "text-zinc-600 hover:text-zinc-900"
              }`}
            >
              <Cookie className="size-3.5" />
              Cookie Consents ({cookieSummary.total})
            </button>
          </div>

          <div className="flex items-center gap-2">
            {activeView === "leads" && (
              <Button variant="outline" size="sm" onClick={handleExportCsv} className="gap-1.5 text-xs font-bold">
                <Download className="size-3.5" />
                Export CSV
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={async () => {
                const res = activeView === "leads" ? await refetchLeads() : await refetchCookies();
                if (res.isError) {
                  toast.error("Failed to sync live records");
                } else {
                  toast.success("Synced live records");
                }
              }}
              disabled={leadsFetching || cookiesFetching}
              className="gap-1.5 text-xs font-bold"
            >
              <RefreshCw
                className={`size-3.5 ${leadsFetching || cookiesFetching ? "animate-spin" : ""}`}
              />
              Refresh
            </Button>
          </div>
        </div>

        {activeView === "leads" ? (
          <SectionCard
            title="Category-Wise Website Form Leads"
            description="Click any row to open the full lead page with structured answers, one-click Call, and WhatsApp outreach."
          >
            {/* Category Tabs */}
            <div className="flex flex-wrap gap-2 pb-4 mb-4 border-b border-zinc-100">
              {CATEGORY_META.map((cat) => {
                const count = cat.id === "all" ? totalLeadsCount : categoryCounts[cat.id] || 0;
                const active = selectedCategory === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setSelectedCategory(cat.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                      active
                        ? "bg-[#05AC5F] text-white border-[#05AC5F]"
                        : "bg-zinc-50 text-zinc-700 border-zinc-200 hover:border-zinc-400"
                    }`}
                  >
                    <span>{cat.label}</span>
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[10px] font-black ${
                        active ? "bg-white/20 text-white" : "bg-white text-zinc-700 border border-zinc-200"
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Search & Status Filter */}
            <div className="flex flex-col sm:flex-row gap-3 mb-4">
              <div className="relative flex-1">
                <Search className="size-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search submitter name, phone, email, city, or ticket ID..."
                  className="pl-9 text-xs"
                />
              </div>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="h-9 rounded-lg border border-zinc-200 bg-white px-3 text-xs font-bold text-zinc-800"
              >
                <option value="all">All Statuses</option>
                {STATUS_OPTIONS.map((st) => (
                  <option key={st} value={st}>
                    {st.replace(/_/g, " ").toUpperCase()}
                  </option>
                ))}
              </select>
            </div>

            {/* Leads Table */}
            {leadsLoading ? (
              <div className="space-y-3 py-6">
                {Array.from({ length: 5 }).map((_, i) => (
                  <div key={i} className="h-14 rounded-xl bg-zinc-100 animate-pulse" />
                ))}
              </div>
            ) : leadsError ? (
              <div className="text-center py-14 border border-rose-200 rounded-2xl bg-rose-50/50 space-y-3">
                <ShieldAlert className="size-8 text-rose-500 mx-auto" />
                <p className="text-sm font-bold text-rose-900">Could not load leads from the server</p>
                <p className="text-xs text-rose-700">
                  {leadsErrorObj instanceof Error ? leadsErrorObj.message : "Please check your connection and try again."}
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => refetchLeads()}
                  className="gap-1.5 text-xs font-bold border-rose-300 text-rose-800 hover:bg-rose-100"
                >
                  <RefreshCw className="size-3.5" />
                  Retry
                </Button>
              </div>
            ) : leads.length === 0 ? (
              <div className="text-center py-14 border border-dashed border-zinc-200 rounded-2xl bg-zinc-50/60">
                <Inbox className="size-8 text-zinc-400 mx-auto mb-2" />
                <p className="text-sm font-bold text-zinc-800">No form leads found in this category</p>
                <p className="text-xs text-zinc-500 mt-1">
                  Submit a form from the website or clear filters to inspect other categories.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-zinc-200">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-zinc-50 border-b border-zinc-200">
                    <tr className="text-[11px] font-black uppercase tracking-wider text-zinc-500">
                      <th className="py-3 px-4">Lead &amp; Submitted</th>
                      <th className="py-3 px-4">Form Submitter</th>
                      <th className="py-3 px-4">Category</th>
                      <th className="py-3 px-4">Summary</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Quick Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 text-xs bg-white">
                    {leads.map((lead) => {
                      const parsed = parseLeadDetails(lead);
                      const rowTel = toTelUri(lead.phone);
                      const rowWa = toWhatsAppUrl(
                        lead.phone,
                        `Hello ${lead.fullName}, QuickPress team regarding your ${lead.categoryLabel} request (${lead.id}).`
                      );
                      return (
                        <tr
                          key={`${lead.sourceCollection}-${lead.id}`}
                          onClick={() => openLeadDetail(lead)}
                          className="hover:bg-zinc-50/80 transition-colors cursor-pointer"
                        >
                          <td className="py-3.5 px-4 align-top whitespace-nowrap">
                            <span className="font-mono font-bold text-zinc-900 block">{lead.id}</span>
                            <span className="text-[11px] text-zinc-500 inline-flex items-center gap-1 mt-0.5">
                              <Calendar className="size-3" />
                              {formatDateTime(lead.createdAt)}
                            </span>
                          </td>

                          <td className="py-3.5 px-4 align-top min-w-[200px]">
                            <p className="font-bold text-zinc-950">{lead.fullName}</p>
                            <div className="mt-1 space-y-0.5 text-[11px] text-zinc-600">
                              {lead.phone ? (
                                <span className="inline-flex items-center gap-1 mr-3">
                                  <Phone className="size-3 text-emerald-600" />
                                  {lead.phone}
                                </span>
                              ) : null}
                              {lead.email ? (
                                <span className="inline-flex items-center gap-1 block truncate max-w-[220px]">
                                  <Mail className="size-3 text-zinc-400" />
                                  {lead.email}
                                </span>
                              ) : null}
                              {lead.city ? (
                                <span className="inline-flex items-center gap-1 text-zinc-500">
                                  <MapPin className="size-3" />
                                  {lead.city}
                                </span>
                              ) : null}
                            </div>
                          </td>

                          <td className="py-3.5 px-4 align-top whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${getCategoryStyle(
                                lead.category
                              )}`}
                            >
                              {getCategoryIcon(lead.category)}
                              {lead.categoryLabel}
                            </span>
                            <div className="mt-1 flex items-center gap-1.5">
                              {lead.isConsultation ? (
                                <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                                  Call Requested
                                </span>
                              ) : null}
                              {lead.consentAccepted ? (
                                <span className="text-[10px] font-semibold text-zinc-500 inline-flex items-center gap-0.5">
                                  <CheckCircle2 className="size-3 text-emerald-600" /> Consent
                                </span>
                              ) : null}
                            </div>
                          </td>

                          <td className="py-3.5 px-4 align-top max-w-xs">
                            <p className="text-xs font-medium text-zinc-700 line-clamp-2 leading-relaxed">
                              {parsed.previewSummary}
                            </p>
                          </td>

                          <td className="py-3.5 px-4 align-top whitespace-nowrap">
                            <StatusPill status={lead.status} />
                          </td>

                          <td
                            className="py-3.5 px-4 align-top text-right whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="inline-flex items-center gap-1.5">
                              {rowTel && (
                                <a
                                  href={rowTel}
                                  title={`Call ${lead.phone}`}
                                  className="inline-flex items-center justify-center h-8 w-8 rounded-lg border border-zinc-200 bg-white text-emerald-700 hover:bg-emerald-50 hover:border-emerald-300 transition-colors"
                                >
                                  <Phone className="size-3.5" />
                                </a>
                              )}
                              {rowWa && (
                                <a
                                  href={rowWa}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title="WhatsApp Now"
                                  className="inline-flex items-center justify-center h-8 w-8 rounded-lg border border-zinc-200 bg-white text-emerald-700 hover:bg-emerald-50 hover:border-emerald-300 transition-colors"
                                >
                                  <MessageCircle className="size-3.5" />
                                </a>
                              )}
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => openLeadDetail(lead)}
                                className="h-8 px-3 text-xs font-bold"
                              >
                                Open
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => handleDeleteLead(lead)}
                                className="h-8 px-2 text-rose-600 hover:text-rose-700 hover:bg-rose-50"
                                aria-label="Delete lead"
                              >
                                <Trash2 className="size-3.5" />
                              </Button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </SectionCard>
        ) : (
          <SectionCard
            title="DPDP Cookie Consent Preferences Audit Log"
            description="Every visitor cookie preference choice (Accepted All, Custom Preferences, or Rejected Non-Essential) synced from QuickPress websites."
          >
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 mb-5">
              <div className="p-3.5 rounded-xl bg-zinc-50 border border-zinc-200">
                <p className="text-[11px] font-bold uppercase text-zinc-500">Accepted All</p>
                <p className="text-xl font-black text-emerald-700 mt-1">{cookieSummary.acceptedAll}</p>
              </div>
              <div className="p-3.5 rounded-xl bg-zinc-50 border border-zinc-200">
                <p className="text-[11px] font-bold uppercase text-zinc-500">Custom Saved</p>
                <p className="text-xl font-black text-zinc-900 mt-1">{cookieSummary.customPreferences}</p>
              </div>
              <div className="p-3.5 rounded-xl bg-zinc-50 border border-zinc-200">
                <p className="text-[11px] font-bold uppercase text-zinc-500">Rejected Optional</p>
                <p className="text-xl font-black text-zinc-700 mt-1">{cookieSummary.rejectedNonEssential}</p>
              </div>
              <div className="p-3.5 rounded-xl bg-zinc-50 border border-zinc-200">
                <p className="text-[11px] font-bold uppercase text-zinc-500">Analytics Opt-In Rate</p>
                <p className="text-xl font-black text-zinc-900 mt-1">{cookieSummary.analyticsOptInRate}%</p>
              </div>
            </div>

            {cookiesLoading ? (
              <div className="space-y-3 py-6">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="h-12 rounded-xl bg-zinc-100 animate-pulse" />
                ))}
              </div>
            ) : cookiesError ? (
              <div className="text-center py-12 border border-rose-200 rounded-2xl bg-rose-50/50 space-y-3">
                <ShieldAlert className="size-8 text-rose-500 mx-auto" />
                <p className="text-sm font-bold text-rose-900">Could not load cookie consent logs</p>
                <p className="text-xs text-rose-700">
                  {cookiesErrorObj instanceof Error ? cookiesErrorObj.message : "Please check your connection and try again."}
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => refetchCookies()}
                  className="gap-1.5 text-xs font-bold border-rose-300 text-rose-800 hover:bg-rose-100"
                >
                  <RefreshCw className="size-3.5" />
                  Retry
                </Button>
              </div>
            ) : cookieConsents.length === 0 ? (
              <div className="text-center py-12 border border-dashed border-zinc-200 rounded-2xl bg-zinc-50/60">
                <Cookie className="size-8 text-zinc-400 mx-auto mb-2" />
                <p className="text-sm font-bold text-zinc-800">No cookie consent records logged yet</p>
                <p className="text-xs text-zinc-500 mt-1">
                  Visitor choices from the website Cookie Consent dialog appear here in real time.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-zinc-200">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-zinc-50 border-b border-zinc-200">
                    <tr className="text-[11px] font-black uppercase tracking-wider text-zinc-500">
                      <th className="py-3 px-4">Consent ID</th>
                      <th className="py-3 px-4">Choice</th>
                      <th className="py-3 px-4">Essential</th>
                      <th className="py-3 px-4">Functional</th>
                      <th className="py-3 px-4">Analytics</th>
                      <th className="py-3 px-4">Page Path</th>
                      <th className="py-3 px-4">Timestamp</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 text-xs bg-white">
                    {cookieConsents.map((item) => (
                      <tr key={item.id} className="hover:bg-zinc-50/80">
                        <td className="py-3 px-4 font-mono font-bold text-zinc-900">{item.id}</td>
                        <td className="py-3 px-4">
                          <StatusPill status={item.consentStatus.replace(/_/g, " ")} />
                        </td>
                        <td className="py-3 px-4 font-semibold text-emerald-700">Active</td>
                        <td className="py-3 px-4 font-semibold">
                          {item.functional ? (
                            <span className="text-emerald-700">Granted</span>
                          ) : (
                            <span className="text-zinc-500">Denied</span>
                          )}
                        </td>
                        <td className="py-3 px-4 font-semibold">
                          {item.analytics ? (
                            <span className="text-emerald-700">Granted</span>
                          ) : (
                            <span className="text-zinc-500">Denied</span>
                          )}
                        </td>
                        <td className="py-3 px-4 font-mono text-zinc-600">{item.sourceUrl || "/"}</td>
                        <td className="py-3 px-4 text-zinc-500 whitespace-nowrap">
                          {formatDateTime(item.createdAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </SectionCard>
        )}
      </div>
    </AdminShell>
  );
}

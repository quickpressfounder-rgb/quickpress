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
  Eye,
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
} from "lucide-react";
import { toast } from "sonner";

import { AdminShell } from "../components/AdminShell";
import { KpiCard, SectionCard, StatusPill } from "../components/AdminUI";
import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/shared/ui/dialog";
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
  "pending",
  "received",
  "in_review",
  "contacted",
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
      setActiveLead((prev) => (prev ? { ...prev, status: editStatus, adminNotes: editNotes } : null));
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

  const extraFormEntries = useMemo(() => {
    if (!activeLead?.rawData) return [];
    const skip = new Set([
      "_id",
      "id",
      "evidenceUrl",
      "passwordHash",
      "contract",
      "contactLogs",
      "adminNotes",
    ]);
    return Object.entries(activeLead.rawData).filter(
      ([k, v]) => !skip.has(k) && v !== null && v !== undefined && v !== ""
    );
  }, [activeLead]);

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
              onClick={() => {
                if (activeView === "leads") refetchLeads();
                else refetchCookies();
                toast.success("Synced live records");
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
            description="Select any category pill below to filter who submitted each form, inspect complete fields, and update follow-up status."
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
                    {st.replace("_", " ").toUpperCase()}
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
                      <th className="py-3 px-4">Inquiry Summary</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 text-xs bg-white">
                    {leads.map((lead) => (
                      <tr
                        key={`${lead.sourceCollection}-${lead.id}`}
                        className="hover:bg-zinc-50/80 transition-colors"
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
                          <p className="font-semibold text-zinc-900 line-clamp-1">{lead.subject || "—"}</p>
                          <p className="text-[11px] text-zinc-600 line-clamp-2 mt-0.5">{lead.message || "—"}</p>
                        </td>

                        <td className="py-3.5 px-4 align-top whitespace-nowrap">
                          <StatusPill status={lead.status} />
                        </td>

                        <td className="py-3.5 px-4 align-top text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => openLeadDetail(lead)}
                              className="h-8 px-2.5 text-xs font-bold gap-1"
                            >
                              <Eye className="size-3.5" />
                              Inspect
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
                    ))}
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

      {/* Lead Full Details Modal */}
      <Dialog open={Boolean(activeLead)} onOpenChange={(open) => !open && setActiveLead(null)}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          {activeLead && (
            <>
              <DialogHeader>
                <div className="flex items-center justify-between gap-2 pr-6">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${getCategoryStyle(
                      activeLead.category
                    )}`}
                  >
                    {getCategoryIcon(activeLead.category)}
                    {activeLead.categoryLabel}
                  </span>
                  <span className="font-mono text-xs text-zinc-500">{activeLead.id}</span>
                </div>
                <DialogTitle className="text-lg font-black text-zinc-950 pt-1">
                  {activeLead.fullName}
                </DialogTitle>
                <DialogDescription className="text-xs text-zinc-500">
                  Submitted on {formatDateTime(activeLead.createdAt)} • Source: {activeLead.sourceCollection}
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-5 mt-2">
                {/* Quick Contact Strip */}
                <div className="flex flex-wrap gap-2">
                  {activeLead.phone && (
                    <a
                      href={`tel:${activeLead.phone}`}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs font-bold text-emerald-900 hover:bg-emerald-100"
                    >
                      <Phone className="size-3.5" />
                      {activeLead.phone}
                    </a>
                  )}
                  {activeLead.email && (
                    <a
                      href={`mailto:${activeLead.email}`}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-50 border border-zinc-200 px-3 py-2 text-xs font-bold text-zinc-900 hover:bg-zinc-100"
                    >
                      <Mail className="size-3.5" />
                      {activeLead.email}
                    </a>
                  )}
                  {activeLead.consentAccepted && (
                    <span className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-50/60 border border-emerald-200 px-3 py-2 text-xs font-semibold text-emerald-800">
                      <ShieldCheck className="size-3.5" />
                      Consent Accepted
                    </span>
                  )}
                </div>

                {/* Primary Message Box */}
                <div className="rounded-2xl border border-zinc-200 bg-zinc-50 p-4 space-y-2">
                  <p className="text-[11px] font-black uppercase tracking-wider text-zinc-500">
                    {activeLead.subject || "Submission Details"}
                  </p>
                  <p className="text-xs text-zinc-800 whitespace-pre-wrap leading-relaxed">
                    {activeLead.message || "No additional text provided."}
                  </p>
                </div>

                {/* Fraud Evidence Preview if present */}
                {typeof activeLead.rawData?.["evidenceUrl"] === "string" && activeLead.rawData["evidenceUrl"] ? (
                  <div className="rounded-2xl border border-rose-200 bg-rose-50/40 p-3 space-y-2">
                    <p className="text-[11px] font-black uppercase text-rose-800">Uploaded Evidence</p>
                    <img
                      src={activeLead.rawData["evidenceUrl"]}
                      alt="Submitted evidence"
                      className="max-h-56 rounded-xl border border-zinc-200 object-contain bg-white"
                    />
                  </div>
                ) : null}

                {/* All Submitted Form Fields */}
                <div className="rounded-2xl border border-zinc-200 bg-white p-4">
                  <p className="text-[11px] font-black uppercase tracking-wider text-zinc-500 mb-3">
                    Complete Form Payload
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                    {extraFormEntries.map(([key, val]) => (
                      <div key={key} className="p-2.5 rounded-xl bg-zinc-50 border border-zinc-100">
                        <span className="text-[10px] font-bold uppercase text-zinc-400 block">{key}</span>
                        <span className="text-zinc-900 font-semibold break-words">
                          {Array.isArray(val) ? val.join(", ") : typeof val === "object" ? JSON.stringify(val) : String(val)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Status & Admin Notes Editor */}
                <div className="rounded-2xl border border-zinc-200 bg-zinc-50 p-4 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold uppercase text-zinc-600 mb-1">
                        Lead Status
                      </label>
                      <select
                        value={editStatus}
                        onChange={(e) => setEditStatus(e.target.value)}
                        className="w-full h-9 rounded-lg border border-zinc-300 bg-white px-3 text-xs font-bold text-zinc-900"
                      >
                        {STATUS_OPTIONS.map((st) => (
                          <option key={st} value={st}>
                            {st.replace("_", " ").toUpperCase()}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold uppercase text-zinc-600 mb-1">
                      Internal Ops / Follow-Up Notes
                    </label>
                    <textarea
                      rows={3}
                      value={editNotes}
                      onChange={(e) => setEditNotes(e.target.value)}
                      placeholder="Add call notes, assignee, or next follow-up date..."
                      className="w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                    />
                  </div>
                  <div className="flex items-center justify-between pt-1">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleDeleteLead(activeLead)}
                      className="text-rose-600 hover:bg-rose-50 text-xs font-bold gap-1.5"
                    >
                      <Trash2 className="size-3.5" />
                      Delete Lead
                    </Button>
                    <Button
                      size="sm"
                      onClick={handleSaveLeadUpdate}
                      disabled={isSaving}
                      className="bg-[#05AC5F] hover:bg-[#048A4C] text-white text-xs font-bold"
                    >
                      {isSaving ? "Saving..." : "Save Status & Notes"}
                    </Button>
                  </div>
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </AdminShell>
  );
}


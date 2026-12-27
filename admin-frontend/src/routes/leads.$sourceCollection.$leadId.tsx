import { useEffect, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Mail,
  MessageSquare,
  Phone,
  Save,
  ShieldCheck,
  Trash2,
  UserCheck,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";

import { AdminShell } from "../components/AdminShell";
import { StatusPill } from "../components/AdminUI";
import { PanelCard } from "../components/layout/PagePrimitives";
import { LeadWhatsappDialog } from "../components/leads/LeadsDialogs";
import {
  deleteAdminLead,
  fetchLead360Detail,
  updateAdminLead,
} from "../api/leads";
import { adminHead } from "../lib/head";
import {
  formatLeadDateTime,
  formatLeadStatusLabel,
  LEAD_PRIORITY_OPTIONS,
  LEAD_STATUS_OPTIONS,
  mapLeadBucketToPillStatus,
  toTelUri,
} from "../lib/leads-kpis";
import { requireAdminSession } from "../lib/require-admin-session";
import { adminRoutes } from "../navigation/admin-routes";

export const Route = createFileRoute("/leads/$sourceCollection/$leadId")({
  beforeLoad: requireAdminSession,
  ssr: false,
  head: () =>
    adminHead(
      "Lead 360° Workspace",
      "Full lead dossier, structured form answers, status pipeline, follow-up timeline & outreach controls."
    ),
  component: Lead360DetailPage,
});

function Lead360DetailPage() {
  const { sourceCollection, leadId } = Route.useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();

  const detailQuery = useQuery({
    queryKey: ["admin", "leads", "detail", sourceCollection, leadId],
    queryFn: () => fetchLead360Detail(sourceCollection, leadId),
    staleTime: 10000,
  });

  const lead = detailQuery.data?.lead;
  const matchedAccounts = detailQuery.data?.matchedAccounts || [];

  const [status, setStatus] = useState("new");
  const [priority, setPriority] = useState("normal");
  const [assignedToName, setAssignedToName] = useState("");
  const [nextFollowUpAt, setNextFollowUpAt] = useState("");
  const [adminNotes, setAdminNotes] = useState("");
  const [followUpNote, setFollowUpNote] = useState("");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [whatsappOpen, setWhatsappOpen] = useState(false);

  useEffect(() => {
    if (!lead) return;
    setStatus(lead.status || "new");
    setPriority(lead.priority || "normal");
    setAssignedToName(lead.assignedToName || "");
    setNextFollowUpAt(lead.nextFollowUpAt || "");
    setAdminNotes(lead.adminNotes || "");
  }, [lead?.id, lead?.updatedAt]);

  const updateMut = useMutation({
    mutationFn: (payload: {
      status?: string;
      priority?: string;
      assignedToName?: string;
      nextFollowUpAt?: string;
      adminNotes?: string;
      followUpNote?: string;
    }) => updateAdminLead(sourceCollection, leadId, payload),
    onSuccess: (res) => {
      toast.success(`Lead updated (${formatLeadStatusLabel(res.lead?.status)})`);
      setFollowUpNote("");
      void qc.invalidateQueries({ queryKey: ["admin", "leads"] });
      void qc.invalidateQueries({ queryKey: ["admin", "unified-leads"] });
      void detailQuery.refetch();
    },
    onError: (err: any) => toast.error(err?.message || "Failed to update lead"),
  });

  const deleteMut = useMutation({
    mutationFn: () => deleteAdminLead(sourceCollection, leadId),
    onSuccess: () => {
      toast.success(`Deleted lead ${leadId}`);
      void qc.invalidateQueries({ queryKey: ["admin", "leads"] });
      void navigate({ to: adminRoutes.leads });
    },
    onError: (err: any) => toast.error(err?.message || "Failed to delete lead"),
  });

  const copyField = (key: string, val: string, label: string) => {
    if (!val) return;
    navigator.clipboard?.writeText(val).then(() => {
      setCopiedKey(key);
      toast.success(`${label} copied`);
      setTimeout(() => setCopiedKey((p) => (p === key ? null : p)), 1500);
    });
  };

  if (detailQuery.isLoading) {
    return (
      <AdminShell title="Lead 360°">
        <div className="space-y-4 py-8">
          <div className="h-28 rounded-xl bg-[#f5f5f5] animate-pulse" />
          <div className="h-64 rounded-xl bg-[#f5f5f5] animate-pulse" />
        </div>
      </AdminShell>
    );
  }

  if (detailQuery.isError || !lead) {
    return (
      <AdminShell title="Lead 360°">
        <div className="rounded-xl border border-[#e5e5e5] bg-white p-10 text-center space-y-3">
          <p className="text-sm font-semibold text-[#171717]">
            Lead record not found or deleted.
          </p>
          <button
            type="button"
            onClick={() => void navigate({ to: adminRoutes.leads })}
            className="inline-flex items-center gap-1.5 h-9 rounded-lg bg-[#286cf0] px-4 text-xs font-medium text-white cursor-pointer"
          >
            <ArrowLeft className="size-3.5" />
            <span>Back to Inbound Leads</span>
          </button>
        </div>
      </AdminShell>
    );
  }

  const telHref = toTelUri(lead.phone);
  const evidenceUrl =
    typeof lead.rawData?.["evidenceUrl"] === "string"
      ? String(lead.rawData["evidenceUrl"])
      : "";

  return (
    <AdminShell title={`${lead.fullName} — Lead 360°`}>
      <div className="space-y-5">
        {/* Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-medium text-[#717680]">
            <button
              type="button"
              onClick={() => void navigate({ to: adminRoutes.leads })}
              className="inline-flex items-center gap-1 rounded-lg border border-[#d5d7da] bg-white px-2.5 py-1.5 text-[#171717] hover:bg-[#fafafa] cursor-pointer"
            >
              <ArrowLeft className="size-3.5" />
              <span>All Leads</span>
            </button>
            <span>/</span>
            <span className="font-mono font-semibold text-[#171717]">{lead.id}</span>
          </div>

          {/* One-Click Stage Transition Buttons */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={updateMut.isPending}
              onClick={() =>
                updateMut.mutate({
                  status: "contacted",
                  followUpNote: "Marked as Contacted from Lead 360° header",
                })
              }
              className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
            >
              <Clock className="size-3.5 text-[#286cf0]" />
              <span>Mark Contacted</span>
            </button>
            <button
              type="button"
              disabled={updateMut.isPending}
              onClick={() =>
                updateMut.mutate({
                  status: "converted",
                  followUpNote: "Marked as Success / Converted",
                })
              }
              className="inline-flex items-center gap-1.5 h-8 rounded-lg bg-[#00a85b] px-3 text-xs font-medium text-white hover:bg-[#008f4c] cursor-pointer"
            >
              <CheckCircle2 className="size-3.5" />
              <span>Mark Success</span>
            </button>
            <button
              type="button"
              disabled={updateMut.isPending}
              onClick={() =>
                updateMut.mutate({
                  status: "closed",
                  followUpNote: "Closed / Dismissed from Lead 360°",
                })
              }
              className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#eb4137] hover:bg-[#eb4137]/5 cursor-pointer"
            >
              <XCircle className="size-3.5" />
              <span>Close Lead</span>
            </button>
          </div>
        </div>

        {/* Hero Identity & Outreach Card */}
        <div className="rounded-xl border border-[#e5e5e5] bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center rounded-md border border-[#e5e5e5] bg-[#fafafa] px-2.5 py-0.5 text-xs font-semibold text-[#171717]">
                  {lead.categoryLabel}
                </span>
                <StatusPill
                  status={mapLeadBucketToPillStatus(lead.statusBucket)}
                  value={formatLeadStatusLabel(lead.status)}
                />
                {lead.isToday ? (
                  <span className="rounded-md bg-[#eff4ff] px-2 py-0.5 text-[11px] font-semibold text-[#286cf0]">
                    Today&apos;s Lead
                  </span>
                ) : null}
                {lead.isConsultation ? (
                  <span className="rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                    Callback Requested
                  </span>
                ) : null}
                {lead.consentAccepted ? (
                  <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-[#00a85b]">
                    <ShieldCheck className="size-3" />
                    DPDP Consent
                  </span>
                ) : null}
              </div>

              <h1 className="text-xl font-bold text-[#171717]">{lead.fullName}</h1>
              <p className="text-xs text-[#717680]">
                <span className="font-mono font-semibold text-[#171717]">{lead.id}</span> ·{" "}
                {formatLeadDateTime(lead.createdAt)}
                {lead.city ? ` · ${lead.city}` : ""}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {telHref ? (
                <a
                  href={telHref}
                  className="inline-flex items-center gap-1.5 h-9 rounded-lg bg-[#286cf0] px-3.5 text-xs font-medium text-white hover:bg-[#1e5bd8]"
                >
                  <Phone className="size-3.5" />
                  <span>Call {lead.phone}</span>
                </a>
              ) : null}
              {lead.phone ? (
                <button
                  type="button"
                  onClick={() => setWhatsappOpen(true)}
                  className="inline-flex items-center gap-1.5 h-9 rounded-lg bg-[#00a85b] px-3.5 text-xs font-medium text-white hover:bg-[#008f4c] cursor-pointer"
                >
                  <MessageSquare className="size-3.5" />
                  <span>WhatsApp ({lead.whatsappCount || 0})</span>
                </button>
              ) : null}
              {lead.email ? (
                <a
                  href={`mailto:${lead.email}?subject=${encodeURIComponent(
                    `QuickPress — ${lead.categoryLabel} (${lead.id})`
                  )}`}
                  className="inline-flex items-center gap-1.5 h-9 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa]"
                >
                  <Mail className="size-3.5" />
                  <span>Email</span>
                </a>
              ) : null}
            </div>
          </div>

          {/* Matched QuickPress Platform Account Banner */}
          {matchedAccounts.length > 0 ? (
            <div className="rounded-lg border border-[#286cf0]/25 bg-[#eff4ff] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-medium text-[#171717]">
                <UserCheck className="size-4 text-[#286cf0]" />
                <span>Existing QuickPress profile found for this phone/email:</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {matchedAccounts.map((acc) => (
                  <button
                    key={`${acc.entityType}-${acc.id}`}
                    type="button"
                    onClick={() => void navigate({ to: acc.route as any })}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[#286cf0]/30 bg-white px-2.5 py-1 text-xs font-semibold text-[#286cf0] hover:bg-[#fafafa] cursor-pointer"
                  >
                    <Building2 className="size-3" />
                    <span>
                      {acc.entityType.toUpperCase()}: {acc.name} ({acc.id})
                    </span>
                    <ExternalLink className="size-3" />
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>

        {/* Workspace Columns */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left 8 Columns: Structured Data & Timeline */}
          <div className="lg:col-span-8 space-y-5">
            <PanelCard title="Primary Contact & Territory">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3">
                  <span className="text-[11px] font-medium text-[#717680] block">
                    Name / Business
                  </span>
                  <span className="mt-1 text-sm font-semibold text-[#171717] block">
                    {lead.fullName}
                  </span>
                </div>

                <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3 flex items-center justify-between gap-2">
                  <div>
                    <span className="text-[11px] font-medium text-[#717680] block">
                      Phone Number
                    </span>
                    <span className="mt-1 font-mono text-sm font-semibold text-[#171717] block">
                      {lead.phone || "Not provided"}
                    </span>
                  </div>
                  {lead.phone ? (
                    <button
                      type="button"
                      onClick={() => copyField("phone", lead.phone, "Phone")}
                      className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-[#d5d7da] bg-white cursor-pointer"
                    >
                      {copiedKey === "phone" ? (
                        <Check className="size-3.5 text-[#00a85b]" />
                      ) : (
                        <Copy className="size-3.5 text-[#717680]" />
                      )}
                    </button>
                  ) : null}
                </div>

                <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-[11px] font-medium text-[#717680] block">
                      Email Address
                    </span>
                    <span className="mt-1 text-sm font-semibold text-[#171717] block break-all">
                      {lead.email || "Not provided"}
                    </span>
                  </div>
                  {lead.email ? (
                    <button
                      type="button"
                      onClick={() => copyField("email", lead.email, "Email")}
                      className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-[#d5d7da] bg-white shrink-0 cursor-pointer"
                    >
                      {copiedKey === "email" ? (
                        <Check className="size-3.5 text-[#00a85b]" />
                      ) : (
                        <Copy className="size-3.5 text-[#717680]" />
                      )}
                    </button>
                  ) : null}
                </div>

                <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3">
                  <span className="text-[11px] font-medium text-[#717680] block">
                    City / PIN / Territory
                  </span>
                  <span className="mt-1 text-sm font-semibold text-[#171717] block">
                    {lead.city || "Not specified"}
                  </span>
                </div>
              </div>
            </PanelCard>

            {(lead.structuredFields || []).length > 0 ? (
              <PanelCard title="Form Submission Answers">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  {lead.structuredFields!.map((field) => (
                    <div
                      key={field.label}
                      className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3"
                    >
                      <span className="text-[11px] font-medium text-[#717680] block">
                        {field.label}
                      </span>
                      {field.isLink ? (
                        <a
                          href={field.value}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-1 inline-flex items-center gap-1 text-sm font-semibold text-[#286cf0] hover:underline break-all"
                        >
                          <span>Open Link</span>
                          <ExternalLink className="size-3.5" />
                        </a>
                      ) : (
                        <span className="mt-1 text-sm font-semibold text-[#171717] block break-words">
                          {field.value}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </PanelCard>
            ) : null}

            {(lead.freeTextMessage || lead.message) ? (
              <PanelCard title="Submitter Message & Notes">
                <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-4 text-sm text-[#171717] whitespace-pre-wrap leading-relaxed">
                  {lead.freeTextMessage || lead.message}
                </div>
              </PanelCard>
            ) : null}

            {evidenceUrl ? (
              <PanelCard title="Uploaded Evidence Screenshot">
                <img
                  src={evidenceUrl}
                  alt="Fraud report evidence"
                  className="max-h-96 rounded-lg border border-[#e5e5e5] object-contain bg-white"
                />
              </PanelCard>
            ) : null}

            <PanelCard title={`Follow-Up & Status Timeline (${(lead.followUpHistory || []).length})`}>
              {(lead.followUpHistory || []).length === 0 ? (
                <p className="text-xs text-[#717680]">No follow-up logs recorded yet.</p>
              ) : (
                <div className="space-y-2.5">
                  {lead.followUpHistory!.map((ev) => (
                    <div
                      key={ev.id}
                      className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] px-3.5 py-3 flex flex-wrap items-start justify-between gap-2 text-xs"
                    >
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-[#171717]">
                            {ev.type === "whatsapp"
                              ? "WhatsApp Outreach"
                              : ev.type === "status_change"
                              ? `Status: ${formatLeadStatusLabel(ev.fromStatus)} → ${formatLeadStatusLabel(ev.toStatus)}`
                              : ev.type === "created"
                              ? "Lead Created"
                              : ev.type === "submitted"
                              ? "Form Submitted"
                              : "Note Added"}
                          </span>
                          {ev.assignedTo ? (
                            <span className="rounded bg-[#eff4ff] px-1.5 py-0.5 text-[10px] font-medium text-[#286cf0]">
                              Owner: {ev.assignedTo}
                            </span>
                          ) : null}
                        </div>
                        {ev.note ? <p className="text-[#171717]">{ev.note}</p> : null}
                        <p className="text-[11px] text-[#717680]">By {ev.actor || "System"}</p>
                      </div>
                      <span className="text-[11px] font-mono text-[#717680] shrink-0">
                        {formatLeadDateTime(ev.at)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </PanelCard>
          </div>

          {/* Right 4 Columns: Status Pipeline Editor & Metadata */}
          <div className="lg:col-span-4 space-y-5">
            <PanelCard title="Status & Follow-Up Controls">
              <div className="space-y-3 text-xs">
                <div>
                  <label className="block text-[11px] font-medium text-[#717680] mb-1">
                    Lead Status
                  </label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value)}
                    className="h-9 w-full rounded-lg border border-[#d5d7da] bg-white px-2.5 text-xs font-semibold text-[#171717]"
                  >
                    {LEAD_STATUS_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-[#717680] mb-1">
                      Priority
                    </label>
                    <select
                      value={priority}
                      onChange={(e) => setPriority(e.target.value)}
                      className="h-9 w-full rounded-lg border border-[#d5d7da] bg-white px-2 text-xs font-medium text-[#171717]"
                    >
                      {LEAD_PRIORITY_OPTIONS.map((p) => (
                        <option key={p.value} value={p.value}>
                          {p.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#717680] mb-1">
                      Assigned Owner
                    </label>
                    <input
                      value={assignedToName}
                      onChange={(e) => setAssignedToName(e.target.value)}
                      placeholder="Ops executive"
                      className="h-9 w-full rounded-lg border border-[#d5d7da] bg-white px-2.5 text-xs text-[#171717]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-[#717680] mb-1">
                    Next Follow-Up Date
                  </label>
                  <input
                    type="datetime-local"
                    value={nextFollowUpAt}
                    onChange={(e) => setNextFollowUpAt(e.target.value)}
                    className="h-9 w-full rounded-lg border border-[#d5d7da] bg-white px-2.5 text-xs text-[#171717]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-[#717680] mb-1">
                    Add Call / Follow-Up Log Entry
                  </label>
                  <input
                    value={followUpNote}
                    onChange={(e) => setFollowUpNote(e.target.value)}
                    placeholder="Short call outcome note for timeline..."
                    className="h-9 w-full rounded-lg border border-[#d5d7da] bg-white px-2.5 text-xs text-[#171717]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-[#717680] mb-1">
                    Internal Ops Notes
                  </label>
                  <textarea
                    rows={4}
                    value={adminNotes}
                    onChange={(e) => setAdminNotes(e.target.value)}
                    placeholder="Pinned summary notes on this lead..."
                    className="w-full rounded-lg border border-[#d5d7da] bg-white p-2.5 text-xs text-[#171717]"
                  />
                </div>

                <button
                  type="button"
                  disabled={updateMut.isPending}
                  onClick={() =>
                    updateMut.mutate({
                      status,
                      priority,
                      assignedToName,
                      nextFollowUpAt,
                      adminNotes,
                      ...(followUpNote.trim() ? { followUpNote: followUpNote.trim() } : {}),
                    })
                  }
                  className="inline-flex w-full items-center justify-center gap-1.5 h-9 rounded-lg bg-[#286cf0] px-4 text-xs font-medium text-white hover:bg-[#1e5bd8] disabled:opacity-50 cursor-pointer"
                >
                  <Save className="size-3.5" />
                  <span>{updateMut.isPending ? "Saving..." : "Save Status & Notes"}</span>
                </button>

                <button
                  type="button"
                  disabled={deleteMut.isPending}
                  onClick={() => {
                    if (window.confirm(`Delete lead ${lead.id} (${lead.fullName}) permanently?`)) {
                      deleteMut.mutate();
                    }
                  }}
                  className="inline-flex w-full items-center justify-center gap-1.5 h-9 rounded-lg border border-[#d5d7da] bg-white px-4 text-xs font-medium text-[#eb4137] hover:bg-[#eb4137]/5 cursor-pointer"
                >
                  <Trash2 className="size-3.5" />
                  <span>Delete Lead</span>
                </button>
              </div>
            </PanelCard>

            <PanelCard title="Record Metadata">
              <div className="space-y-2 text-xs">
                <div className="flex justify-between py-1.5 border-b border-[#e5e5e5]">
                  <span className="text-[#717680]">Ticket ID</span>
                  <span className="font-mono font-semibold text-[#171717]">{lead.id}</span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-[#e5e5e5]">
                  <span className="text-[#717680]">Source Collection</span>
                  <span className="font-mono text-[#171717]">{lead.sourceCollection}</span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-[#e5e5e5]">
                  <span className="text-[#717680]">Stage Bucket</span>
                  <span className="font-semibold text-[#171717] uppercase">
                    {lead.statusBucket || "pending"}
                  </span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-[#e5e5e5]">
                  <span className="text-[#717680]">Last Contacted</span>
                  <span className="text-[#171717]">{formatLeadDateTime(lead.lastContactedAt)}</span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-[#e5e5e5]">
                  <span className="text-[#717680]">Submitted At</span>
                  <span className="text-[#171717]">{formatLeadDateTime(lead.createdAt)}</span>
                </div>
                <div className="flex justify-between py-1.5">
                  <span className="text-[#717680]">Last Updated</span>
                  <span className="text-[#171717]">{formatLeadDateTime(lead.updatedAt)}</span>
                </div>
              </div>
            </PanelCard>
          </div>
        </div>
      </div>

      <LeadWhatsappDialog
        lead={whatsappOpen ? lead : null}
        onClose={() => {
          setWhatsappOpen(false);
          void detailQuery.refetch();
        }}
      />
    </AdminShell>
  );
}


import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Building2,
  CheckCircle2,
  Download,
  Eye,
  History,
  Mail,
  Megaphone,
  Palette,
  RefreshCw,
  Reply,
  RotateCcw,
  Scale,
  Send,
  Trash2,
  Truck,
  Users,
} from "lucide-react";
import { toast } from "sonner";

import { AdminShell } from "../components/AdminShell";
import { StatusPill } from "../components/AdminUI";
import { EmailAgreementsAndNoticesTab } from "../components/emails/EmailAgreementsAndNoticesTab";
import { EmailAudienceComposerTab } from "../components/emails/EmailAudienceComposerTab";
import {
  PageHeaderBar,
  PanelCard,
  ScopedFilterBar,
  TappableKpiTile,
} from "../components/layout/PagePrimitives";
import {
  DEFAULT_TARGETING_STATE,
  type TargetingState,
} from "../components/messaging/RecipientTargetSelector";
import { AnimatedCounter } from "../components/ui/AnimatedCounter";
import { Button } from "@/shared/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/dialog";
import { Input } from "@/shared/ui/input";
import { Label } from "@/shared/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/shared/ui/tabs";
import { Textarea } from "@/shared/ui/textarea";
import {
  deleteEmail,
  fetchEmailDetail,
  fetchEmailsCommand,
  replyToEmail,
  resendEmail,
  sendCustomEmail,
  type EmailLog,
} from "../api/emails";
import { exportCsvData } from "../lib/crm-pdf-export";
import { adminHead } from "../lib/head";
import { requireAdminSession } from "../lib/require-admin-session";
import { CampaignsTab, TemplateStudioTab, ThreadViewer } from "./-email-studio-campaigns";

export const Route = createFileRoute("/emails")({
  beforeLoad: requireAdminSession,
  ssr: false,
  head: () =>
    adminHead(
      "Email Automation & Communication Hub",
      "Multi-role emails, official notices, Partner & Rider agreements and sender activity audit."
    ),
  component: AdminEmailsHubPage,
});

function formatIst(iso?: string): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso.slice(0, 16);
  }
}

function AdminEmailsHubPage() {
  const queryClient = useQueryClient();

  const [activeTab, setActiveTab] = useState<
    "dispatch" | "logs" | "agreements" | "campaigns" | "templates"
  >("dispatch");

  // Single-line Scoped Filters
  const [timeframe, setTimeframe] = useState("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [audienceFilter, setAudienceFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [searchQ, setSearchQ] = useState("");

  // Prefill state for Composer tab when triggered from Area strip or Agreements Notice button
  const [composerKey, setComposerKey] = useState(0);
  const [composerTargeting, setComposerTargeting] = useState<TargetingState>(
    DEFAULT_TARGETING_STATE
  );
  const [composerPrefill, setComposerPrefill] = useState<{
    emailType?: string;
    subject?: string;
    message?: string;
    explicitEmails?: string[];
  } | null>(null);

  // Inspect / Reply / Quick Compose Dialogs
  const [inspectEmailId, setInspectEmailId] = useState<string | null>(null);
  const [replyTarget, setReplyTarget] = useState<EmailLog | null>(null);
  const [composeOpen, setComposeOpen] = useState(false);

  const [formTo, setFormTo] = useState("");
  const [formName, setFormName] = useState("");
  const [formCc, setFormCc] = useState("");
  const [formAudience, setFormAudience] = useState("customer");
  const [formCategory, setFormCategory] = useState("manual");
  const [formEmailType, setFormEmailType] = useState("manual");
  const [formSubject, setFormSubject] = useState("");
  const [formMessage, setFormMessage] = useState("");

  const cmdQuery = useQuery({
    queryKey: [
      "admin",
      "emails-command",
      timeframe,
      dateFrom,
      dateTo,
      audienceFilter,
      categoryFilter,
      statusFilter,
      searchQ,
    ],
    queryFn: () =>
      fetchEmailsCommand({
        timeframe,
        dateFrom: timeframe === "custom" ? dateFrom : "",
        dateTo: timeframe === "custom" ? dateTo : "",
        audience: audienceFilter,
        category: categoryFilter,
        status: statusFilter,
        q: searchQ,
      }),
    placeholderData: keepPreviousData,
  });

  const detailQuery = useQuery({
    queryKey: ["admin", "emails", "detail", inspectEmailId],
    queryFn: () => fetchEmailDetail(inspectEmailId!),
    enabled: Boolean(inspectEmailId),
  });

  const sendMutation = useMutation({
    mutationFn: sendCustomEmail,
    onSuccess: (res) => {
      if (res.ok) {
        toast.success("Email dispatched and logged.");
        setComposeOpen(false);
        setFormTo("");
        setFormName("");
        setFormCc("");
        setFormSubject("");
        setFormMessage("");
        queryClient.invalidateQueries({ queryKey: ["admin", "emails"] });
        queryClient.invalidateQueries({ queryKey: ["admin", "emails-command"] });
      } else {
        toast.error(res.error || "Dispatch failed.");
      }
    },
    onError: (err: any) => toast.error(err?.message || "Email dispatch failed."),
  });

  const replyMutation = useMutation({
    mutationFn: (p: { id: string; message: string; subject: string; cc?: string }) =>
      replyToEmail(p.id, {
        message: p.message,
        subject: p.subject,
        ...(p.cc ? { cc: p.cc } : {}),
      }),
    onSuccess: (res) => {
      if (res.ok) {
        toast.success("Reply sent.");
        setReplyTarget(null);
        setFormMessage("");
        queryClient.invalidateQueries({ queryKey: ["admin", "emails"] });
        queryClient.invalidateQueries({ queryKey: ["admin", "emails-command"] });
      } else {
        toast.error(res.error || "Reply failed.");
      }
    },
    onError: (err: any) => toast.error(err?.message || "Reply failed."),
  });

  const resendMutation = useMutation({
    mutationFn: resendEmail,
    onSuccess: (res) => {
      if (res.ok) {
        toast.success("Email re-dispatched.");
        queryClient.invalidateQueries({ queryKey: ["admin", "emails-command"] });
      } else {
        toast.error(res.error || "Resend failed.");
      }
    },
    onError: (err: any) => toast.error(err?.message || "Resend failed."),
  });

  const deleteMutation = useMutation({
    mutationFn: deleteEmail,
    onSuccess: (res) => {
      if (res.ok) {
        toast.success("Email record removed.");
        setInspectEmailId(null);
        queryClient.invalidateQueries({ queryKey: ["admin", "emails-command"] });
      } else {
        toast.error(res.error || "Delete failed.");
      }
    },
    onError: (err: any) => toast.error(err?.message || "Delete failed."),
  });

  const data = cmdQuery.data;
  const summary = data?.summary;
  const emailLogs = data?.items ?? [];
  const activityLogs = data?.activityLogs ?? [];
  const areaStats = data?.areaStats ?? [];

  const handleOpenReply = (item: EmailLog) => {
    setReplyTarget(item);
    setFormTo(item.recipient);
    setFormName(item.recipientName);
    setFormCc(Array.isArray(item.cc) ? item.cc.join(", ") : item.cc || "");
    const sub = item.subject || "";
    setFormSubject(sub.startsWith("Re:") ? sub : `Re: ${sub}`);
    setFormMessage("");
  };

  const prefillComposerForNotice = (prefill: {
    email: string;
    name: string;
    role: "partner" | "rider";
  }) => {
    setComposerTargeting({
      ...DEFAULT_TARGETING_STATE,
      mode: "individual",
      audience: prefill.role,
      search: prefill.email,
    });
    setComposerPrefill({
      emailType: "notice",
      subject: `Official Notice for ${prefill.name}`,
      message:
        prefill.role === "partner"
          ? "Dear Partner, please review this operational & SLA compliance notice from QuickPress Operations."
          : "Dear Captain, please review this fleet operational & settlement compliance notice from QuickPress Fleet Control.",
      explicitEmails: [prefill.email],
    });
    setComposerKey((k) => k + 1);
    setActiveTab("dispatch");
    toast.info(`Loaded notice draft for ${prefill.name}`);
  };

  const hasFilters =
    timeframe !== "all" ||
    audienceFilter !== "all" ||
    categoryFilter !== "all" ||
    statusFilter !== "all" ||
    searchQ.trim() !== "";

  return (
    <AdminShell
      title="Email Automation & Communication Hub"
      subtitle="Multi-role emails, official notices, Partner & Rider agreements and sender activity audit"
    >
      <div className="space-y-6 pb-10">
        <PageHeaderBar
          eyebrow="EMAIL & LEGAL COMMUNICATIONS"
          title="Multi-Role Email, Notice & Agreement Command"
          dateLabel={data?.todayIst ? `IST ${data.todayIst}` : ""}
          actions={
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setFormTo("");
                  setFormName("");
                  setFormCc("");
                  setFormSubject("");
                  setFormMessage("");
                  setFormEmailType("manual");
                  setComposeOpen(true);
                }}
                className="h-8 bg-[#286cf0] hover:bg-[#1f5ad1] text-white text-xs font-medium"
              >
                <Send className="size-3.5 mr-1.5" />
                Quick Email
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={emailLogs.length === 0}
                onClick={() =>
                  exportCsvData(
                    "email_dispatch_logs",
                    emailLogs.map((e) => ({
                      createdAt: e.createdAt,
                      recipient: e.recipient,
                      recipientName: e.recipientName,
                      audience: e.audience,
                      type: e.emailType || e.category,
                      subject: e.subject,
                      sentBy: e.sentByName || "System",
                      status: e.status,
                    }))
                  )
                }
                className="h-8 border-[#d5d7da] bg-white text-xs text-[#171717]"
              >
                <Download className="size-3.5 mr-1.5" />
                Export CSV
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => cmdQuery.refetch()}
                className="h-8 border-[#d5d7da] bg-white text-xs text-[#171717]"
              >
                <RefreshCw className={`size-3.5 ${cmdQuery.isFetching ? "animate-spin" : ""}`} />
              </Button>
            </div>
          }
        />

        {/* Single-line Scoped Filter Bar */}
        <ScopedFilterBar
          singleLine
          showReset={hasFilters}
          onReset={() => {
            setTimeframe("all");
            setDateFrom("");
            setDateTo("");
            setAudienceFilter("all");
            setCategoryFilter("all");
            setStatusFilter("all");
            setSearchQ("");
          }}
        >
          <Select value={timeframe} onValueChange={setTimeframe}>
            <SelectTrigger className="h-8 w-[124px] border-[#d5d7da] bg-white text-xs text-[#171717]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Time</SelectItem>
              <SelectItem value="today">Today (IST)</SelectItem>
              <SelectItem value="7d">Last 7 Days</SelectItem>
              <SelectItem value="30d">Last 30 Days</SelectItem>
              <SelectItem value="custom">Custom</SelectItem>
            </SelectContent>
          </Select>

          {timeframe === "custom" ? (
            <>
              <Input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="h-8 w-[132px] border-[#d5d7da] bg-white text-xs"
              />
              <Input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="h-8 w-[132px] border-[#d5d7da] bg-white text-xs"
              />
            </>
          ) : null}

          <Select value={audienceFilter} onValueChange={setAudienceFilter}>
            <SelectTrigger className="h-8 w-[132px] border-[#d5d7da] bg-white text-xs text-[#171717]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Audiences</SelectItem>
              <SelectItem value="customer">Customers</SelectItem>
              <SelectItem value="partner">Partners</SelectItem>
              <SelectItem value="rider">Riders</SelectItem>
              <SelectItem value="admin">Admin</SelectItem>
            </SelectContent>
          </Select>

          <Select value={categoryFilter} onValueChange={setCategoryFilter}>
            <SelectTrigger className="h-8 w-[136px] border-[#d5d7da] bg-white text-xs text-[#171717]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Categories</SelectItem>
              <SelectItem value="manual">Offers &amp; Manual</SelectItem>
              <SelectItem value="alert">Notices &amp; Alerts</SelectItem>
              <SelectItem value="onboarding">Agreements</SelectItem>
              <SelectItem value="finance">Finance / Payout</SelectItem>
              <SelectItem value="order">Order Flow</SelectItem>
            </SelectContent>
          </Select>

          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="h-8 w-[116px] border-[#d5d7da] bg-white text-xs text-[#171717]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Status</SelectItem>
              <SelectItem value="sent">Delivered</SelectItem>
              <SelectItem value="failed">Failed</SelectItem>
            </SelectContent>
          </Select>

          <Input
            value={searchQ}
            onChange={(e) => setSearchQ(e.target.value)}
            placeholder="Search recipient, subject, sender admin..."
            className="h-8 min-w-[180px] flex-1 border-[#d5d7da] bg-white text-xs"
          />
        </ScopedFilterBar>

        {/* 6 Tappable Eyris KPI Tiles */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3.5">
          <TappableKpiTile
            label="Today Emails Sent"
            value={<AnimatedCounter value={summary?.todaySent ?? 0} format="number" />}
            subtext={`${summary?.totalLogs ?? 0} total logs in filter`}
            icon={<Send className="size-4" />}
            tone="primary"
            onClick={() => {
              setTimeframe("today");
              setActiveTab("logs");
            }}
          />
          <TappableKpiTile
            label="Customer Emails"
            value={<AnimatedCounter value={summary?.customerEmails ?? 0} format="number" />}
            subtext={`${summary?.directoryCounts?.customers ?? 0} registered customers`}
            icon={<Users className="size-4" />}
            onClick={() => {
              setAudienceFilter("customer");
              setActiveTab("logs");
            }}
          />
          <TappableKpiTile
            label="Partner Emails"
            value={<AnimatedCounter value={summary?.partnerEmails ?? 0} format="number" />}
            subtext={`${summary?.directoryCounts?.partners ?? 0} partner hubs`}
            icon={<Building2 className="size-4" />}
            onClick={() => {
              setAudienceFilter("partner");
              setActiveTab("logs");
            }}
          />
          <TappableKpiTile
            label="Rider / Captain Emails"
            value={<AnimatedCounter value={summary?.riderEmails ?? 0} format="number" />}
            subtext={`${summary?.directoryCounts?.riders ?? 0} Captains & Own-Fleet`}
            icon={<Truck className="size-4" />}
            onClick={() => {
              setAudienceFilter("rider");
              setActiveTab("logs");
            }}
          />
          <TappableKpiTile
            label="Notices & Agreements"
            value={<AnimatedCounter value={summary?.noticesAndAgreements ?? 0} format="number" />}
            subtext="Partner SLA & Fleet notices"
            icon={<Scale className="size-4" />}
            onClick={() => setActiveTab("agreements")}
          />
          <TappableKpiTile
            label="Open Rate & Health"
            value={<AnimatedCounter value={summary?.openRate ?? 0} format="percent" />}
            subtext={`${summary?.failedCount ?? 0} failed · ${summary?.clickRate ?? 0}% clicks`}
            icon={<CheckCircle2 className="size-4" />}
            tone={(summary?.failedCount ?? 0) > 0 ? "danger" : "default"}
            onClick={() => {
              if ((summary?.failedCount ?? 0) > 0) setStatusFilter("failed");
              setActiveTab("logs");
            }}
          />
        </div>

        {/* Workspace Navigation Tabs */}
        <Tabs
          value={activeTab}
          onValueChange={(v) => setActiveTab(v as any)}
          className="space-y-4"
        >
          <TabsList className="h-auto w-full flex-wrap justify-start gap-1 rounded-lg border border-[#e5e5e5] bg-white p-1">
            <TabsTrigger value="dispatch" className="text-xs font-medium px-3 py-1.5">
              <Send className="size-3.5 mr-1.5" />
              Audience &amp; Bulk Dispatch
            </TabsTrigger>
            <TabsTrigger value="logs" className="text-xs font-medium px-3 py-1.5">
              <History className="size-3.5 mr-1.5" />
              Email &amp; Activity Audit ({emailLogs.length})
            </TabsTrigger>
            <TabsTrigger value="agreements" className="text-xs font-medium px-3 py-1.5">
              <Scale className="size-3.5 mr-1.5" />
              Notices &amp; Agreements
            </TabsTrigger>
            <TabsTrigger value="campaigns" className="text-xs font-medium px-3 py-1.5">
              <Megaphone className="size-3.5 mr-1.5" />
              Marketing Campaigns
            </TabsTrigger>
            <TabsTrigger value="templates" className="text-xs font-medium px-3 py-1.5">
              <Palette className="size-3.5 mr-1.5" />
              Template Studio
            </TabsTrigger>
          </TabsList>

          {/* TAB 1: UNIFIED COMPOSER + AREA TARGETING */}
          <TabsContent value="dispatch" className="space-y-5">
            <EmailAudienceComposerTab
              key={composerKey}
              initialTargeting={composerTargeting}
              initialPrefill={composerPrefill}
              onDispatched={() =>
                queryClient.invalidateQueries({ queryKey: ["admin", "emails-command"] })
              }
            />

            {/* Area & Pincode Reach Strip for 1-Click Area Offer Emails */}
            {areaStats.length > 0 ? (
              <PanelCard title="Quick Territory & Area Email Target">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  {areaStats.slice(0, 8).map((area) => (
                    <div
                      key={area.city}
                      className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-[#171717] truncate">{area.city}</p>
                        <p className="text-[11px] text-[#717680] truncate">
                          {area.customersCount ?? 0} Cust · {area.partnersCount ?? 0} Partner ·{" "}
                          {area.ridersCount ?? 0} Rider
                        </p>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={area.city === "Unassigned Area"}
                        onClick={() => {
                          setComposerTargeting({
                            ...DEFAULT_TARGETING_STATE,
                            city: area.city,
                          });
                          setComposerPrefill({
                            emailType: "offer",
                            subject: `Exclusive ${area.city} Service Offer`,
                            message: `Special express offer now live across ${area.city}.`,
                          });
                          setComposerKey((k) => k + 1);
                          toast.info(`Selected ${area.city} area offer target`);
                        }}
                        className="h-7 shrink-0 border-[#d5d7da] bg-white px-2 text-[11px]"
                      >
                        Target
                      </Button>
                    </div>
                  ))}
                </div>
              </PanelCard>
            ) : null}
          </TabsContent>

          {/* TAB 2: DELIVERED EMAIL LOGS + ADMIN ACTIVITY AUDIT */}
          <TabsContent value="logs" className="space-y-5">
            <PanelCard title={`Dispatched Email Logs (${emailLogs.length})`}>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#e5e5e5] text-[11px] font-medium text-[#717680]">
                    <tr>
                      <th className="py-2.5 pr-4">Recipient &amp; Role</th>
                      <th className="py-2.5 pr-4">Subject &amp; Type</th>
                      <th className="py-2.5 pr-4">Sent By Admin</th>
                      <th className="py-2.5 pr-4">Engagement</th>
                      <th className="py-2.5 pr-4">Sent At (IST)</th>
                      <th className="py-2.5 pr-4">Status</th>
                      <th className="py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#e5e5e5]">
                    {emailLogs.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-8 text-center text-[#717680]">
                          No email logs match current filters.
                        </td>
                      </tr>
                    ) : (
                      emailLogs.map((item) => (
                        <tr key={item.id} className="hover:bg-[#fafafa]">
                          <td className="py-2.5 pr-4">
                            <p className="font-semibold text-[#171717] truncate max-w-[180px]">
                              {item.recipientName || item.recipient}
                            </p>
                            <p className="text-[11px] text-[#717680] truncate max-w-[200px]">
                              {item.recipient} ·{" "}
                              <span className="capitalize">{item.audience}</span>
                            </p>
                          </td>
                          <td className="py-2.5 pr-4 max-w-xs">
                            <p className="font-medium text-[#171717] truncate">{item.subject}</p>
                            <span className="inline-block rounded border border-[#e5e5e5] bg-[#fafafa] px-1.5 py-0.5 text-[10px] font-medium text-[#717680] uppercase">
                              {item.emailType || item.category}
                            </span>
                          </td>
                          <td className="py-2.5 pr-4 text-[11px]">
                            <p className="font-medium text-[#171717]">
                              {item.sentByName || "Automated System"}
                            </p>
                            <p className="text-[#717680] truncate max-w-[140px]">
                              {item.sentByEmail || item.sender}
                            </p>
                          </td>
                          <td className="py-2.5 pr-4 text-[11px] tabular-nums text-[#717680]">
                            <span>{item.openCount || 0} opens</span>
                            <span className="mx-1">·</span>
                            <span>{item.clickCount || 0} clicks</span>
                          </td>
                          <td className="py-2.5 pr-4 text-[11px] text-[#717680] whitespace-nowrap">
                            {formatIst(item.createdAt)}
                          </td>
                          <td className="py-2.5 pr-4">
                            <StatusPill value={item.status} />
                          </td>
                          <td className="py-2.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => setInspectEmailId(item.id)}
                                className="h-7 border-[#d5d7da] bg-white px-2 text-[11px]"
                                title="Inspect Email & Thread"
                              >
                                <Eye className="size-3" />
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => handleOpenReply(item)}
                                className="h-7 border-[#d5d7da] bg-white px-2 text-[11px]"
                                title="Reply"
                              >
                                <Reply className="size-3" />
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={resendMutation.isPending}
                                onClick={() => resendMutation.mutate(item.id)}
                                className="h-7 border-[#d5d7da] bg-white px-2 text-[11px]"
                                title="Resend"
                              >
                                <RotateCcw className="size-3" />
                              </Button>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </PanelCard>

            {/* Admin Email Activity Audit Trail */}
            <PanelCard
              title={`Admin Email Activity Audit Trail (${activityLogs.length})`}
              icon={<History className="size-4 text-[#286cf0]" />}
            >
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#e5e5e5] text-[11px] font-medium text-[#717680]">
                    <tr>
                      <th className="py-2.5 pr-4">Timestamp (IST)</th>
                      <th className="py-2.5 pr-4">Sent By Admin</th>
                      <th className="py-2.5 pr-4">Action &amp; Type</th>
                      <th className="py-2.5 pr-4">Target Audience &amp; Area</th>
                      <th className="py-2.5 pr-4">Subject &amp; Preview</th>
                      <th className="py-2.5 text-right">Delivered / Failed</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#e5e5e5]">
                    {activityLogs.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-6 text-center text-[#717680]">
                          Admin email dispatches will be recorded here with full sender attribution.
                        </td>
                      </tr>
                    ) : (
                      activityLogs.map((log) => (
                        <tr key={log.id} className="hover:bg-[#fafafa]">
                          <td className="py-2.5 pr-4 text-[11px] text-[#717680] whitespace-nowrap">
                            {formatIst(log.createdAt)}
                          </td>
                          <td className="py-2.5 pr-4">
                            <p className="font-semibold text-[#171717]">{log.sentByName}</p>
                            <p className="text-[11px] text-[#717680]">
                              {log.sentByEmail || log.sentByRole}
                            </p>
                          </td>
                          <td className="py-2.5 pr-4 text-[11px]">
                            <p className="font-medium text-[#171717] capitalize">
                              {log.actionType.replace(/_/g, " ")}
                            </p>
                            <span className="inline-block rounded border border-[#e5e5e5] bg-[#fafafa] px-1.5 py-0.5 text-[10px]">
                              {log.category}
                            </span>
                          </td>
                          <td className="py-2.5 pr-4 text-[11px]">
                            <p className="font-medium text-[#171717]">{log.targetSummary}</p>
                            {(log.recipientSamples || []).length > 0 ? (
                              <p className="text-[#717680] truncate max-w-[200px]">
                                {log.recipientSamples.join(", ")}
                              </p>
                            ) : null}
                          </td>
                          <td className="py-2.5 pr-4 max-w-xs">
                            <p className="font-medium text-[#171717] truncate">{log.title}</p>
                            <p className="text-[11px] text-[#717680] truncate">
                              {log.messagePreview}
                            </p>
                          </td>
                          <td className="py-2.5 text-right tabular-nums whitespace-nowrap">
                            <span className="font-semibold text-[#048a4c]">
                              {log.deliveredCount} ok
                            </span>
                            {log.failedCount > 0 ? (
                              <span className="ml-1 text-[#eb4137]">
                                / {log.failedCount} fail
                              </span>
                            ) : null}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </PanelCard>
          </TabsContent>

          {/* TAB 3: PARTNER & RIDER AGREEMENTS + OFFICIAL NOTICES */}
          <TabsContent value="agreements">
            <EmailAgreementsAndNoticesTab onSendNoticeEmail={prefillComposerForNotice} />
          </TabsContent>

          {/* TAB 4: MARKETING CAMPAIGNS */}
          <TabsContent value="campaigns">
            <CampaignsTab />
          </TabsContent>

          {/* TAB 5: TEMPLATE STUDIO */}
          <TabsContent value="templates">
            <TemplateStudioTab />
          </TabsContent>
        </Tabs>
      </div>

      {/* Inspect Email + Thread Dialog */}
      {inspectEmailId ? (
        <Dialog open={Boolean(inspectEmailId)} onOpenChange={() => setInspectEmailId(null)}>
          <DialogContent className="max-w-3xl max-h-[88vh] overflow-y-auto bg-white border-[#e5e5e5]">
            <DialogHeader>
              <DialogTitle className="text-sm font-bold text-[#171717]">
                {detailQuery.data?.subject || "Inspect Dispatched Email"}
              </DialogTitle>
              <DialogDescription className="text-xs text-[#717680]">
                To: {detailQuery.data?.recipient || "..."} · Sent By:{" "}
                {detailQuery.data?.sentByName || "Automated System"}
              </DialogDescription>
            </DialogHeader>

            {detailQuery.data ? (
              <div className="space-y-4">
                <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-2">
                  <iframe
                    srcDoc={detailQuery.data.htmlBody || detailQuery.data.plainText || ""}
                    title="Email HTML Body"
                    className="w-full h-[360px] rounded bg-white border border-[#e5e5e5]"
                    sandbox="allow-same-origin"
                  />
                </div>
                <ThreadViewer
                  emailId={detailQuery.data.id}
                  onReply={(item) => {
                    setInspectEmailId(null);
                    handleOpenReply(item);
                  }}
                />
                <div className="flex items-center justify-between pt-2 border-t border-[#e5e5e5]">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => deleteMutation.mutate(detailQuery.data!.id)}
                    className="h-8 text-xs text-[#eb4137] border-[#d5d7da]"
                  >
                    <Trash2 className="size-3.5 mr-1.5" />
                    Delete Record
                  </Button>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => resendMutation.mutate(detailQuery.data!.id)}
                      className="h-8 text-xs border-[#d5d7da]"
                    >
                      <RotateCcw className="size-3.5 mr-1.5" />
                      Re-send
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => {
                        const target = detailQuery.data!;
                        setInspectEmailId(null);
                        handleOpenReply(target);
                      }}
                      className="h-8 bg-[#286cf0] hover:bg-[#1f5ad1] text-white text-xs"
                    >
                      <Reply className="size-3.5 mr-1.5" />
                      Reply in Thread
                    </Button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="py-10 text-center text-xs text-[#717680]">Loading email payload...</div>
            )}
          </DialogContent>
        </Dialog>
      ) : null}

      {/* Reply Dialog */}
      {replyTarget ? (
        <Dialog open={Boolean(replyTarget)} onOpenChange={() => setReplyTarget(null)}>
          <DialogContent className="max-w-lg bg-white border-[#e5e5e5]">
            <DialogHeader>
              <DialogTitle className="text-sm font-bold text-[#171717]">
                Reply to {replyTarget.recipientName || replyTarget.recipient}
              </DialogTitle>
              <DialogDescription className="text-xs text-[#717680]">
                {replyTarget.recipient}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3 text-xs">
              <div>
                <Label className="text-xs font-medium">Subject</Label>
                <Input
                  value={formSubject}
                  onChange={(e) => setFormSubject(e.target.value)}
                  className="mt-1 h-8 border-[#d5d7da]"
                />
              </div>
              <div>
                <Label className="text-xs font-medium">CC (Optional)</Label>
                <Input
                  value={formCc}
                  onChange={(e) => setFormCc(e.target.value)}
                  className="mt-1 h-8 border-[#d5d7da]"
                />
              </div>
              <div>
                <Label className="text-xs font-medium">Reply Body *</Label>
                <Textarea
                  rows={5}
                  value={formMessage}
                  onChange={(e) => setFormMessage(e.target.value)}
                  className="mt-1 border-[#d5d7da]"
                />
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" size="sm" onClick={() => setReplyTarget(null)}>
                Cancel
              </Button>
              <Button
                size="sm"
                disabled={replyMutation.isPending || !formMessage.trim()}
                onClick={() =>
                  replyMutation.mutate({
                    id: replyTarget.id,
                    message: formMessage.trim(),
                    subject: formSubject.trim(),
                    ...(formCc.trim() ? { cc: formCc.trim() } : {}),
                  })
                }
                className="bg-[#286cf0] hover:bg-[#1f5ad1] text-white"
              >
                <Send className="size-3.5 mr-1.5" />
                Send Reply
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}

      {/* Quick Direct Single Email Dialog */}
      <Dialog open={composeOpen} onOpenChange={setComposeOpen}>
        <DialogContent className="max-w-lg bg-white border-[#e5e5e5]">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold text-[#171717] flex items-center gap-2">
              <Mail className="size-4 text-[#286cf0]" /> Quick Direct Email
            </DialogTitle>
            <DialogDescription className="text-xs text-[#717680]">
              Send an immediate offer, notice, alert, or agreement message to any recipient.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <Label className="text-xs font-medium">Recipient Email *</Label>
                <Input
                  type="email"
                  value={formTo}
                  onChange={(e) => setFormTo(e.target.value)}
                  placeholder="name@domain.com"
                  className="mt-1 h-8 border-[#d5d7da]"
                />
              </div>
              <div>
                <Label className="text-xs font-medium">Recipient Name</Label>
                <Input
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  className="mt-1 h-8 border-[#d5d7da]"
                />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <Label className="text-xs font-medium">Audience</Label>
                <Select value={formAudience} onValueChange={setFormAudience}>
                  <SelectTrigger className="mt-1 h-8 border-[#d5d7da] text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="customer">Customer</SelectItem>
                    <SelectItem value="partner">Partner</SelectItem>
                    <SelectItem value="rider">Rider</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-xs font-medium">Type</Label>
                <Select value={formEmailType} onValueChange={setFormEmailType}>
                  <SelectTrigger className="mt-1 h-8 border-[#d5d7da] text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="manual">Direct</SelectItem>
                    <SelectItem value="offer">Offer</SelectItem>
                    <SelectItem value="notice">Notice</SelectItem>
                    <SelectItem value="alert">Alert</SelectItem>
                    <SelectItem value="agreement">Agreement</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-xs font-medium">Category</Label>
                <Select value={formCategory} onValueChange={setFormCategory}>
                  <SelectTrigger className="mt-1 h-8 border-[#d5d7da] text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="manual">Manual</SelectItem>
                    <SelectItem value="alert">Alert / Notice</SelectItem>
                    <SelectItem value="onboarding">Agreement</SelectItem>
                    <SelectItem value="finance">Finance</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div>
              <Label className="text-xs font-medium">Subject *</Label>
              <Input
                value={formSubject}
                onChange={(e) => setFormSubject(e.target.value)}
                className="mt-1 h-8 border-[#d5d7da]"
              />
            </div>
            <div>
              <Label className="text-xs font-medium">Message *</Label>
              <Textarea
                rows={4}
                value={formMessage}
                onChange={(e) => setFormMessage(e.target.value)}
                className="mt-1 border-[#d5d7da]"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setComposeOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={sendMutation.isPending || !formTo.trim() || !formSubject.trim() || !formMessage.trim()}
              onClick={() =>
                sendMutation.mutate({
                  to: formTo.trim(),
                  ...(formName.trim() ? { recipient_name: formName.trim() } : {}),
                  ...(formCc.trim() ? { cc: formCc.trim() } : {}),
                  subject: formSubject.trim(),
                  message: formMessage.trim(),
                  audience: formAudience,
                  category: formCategory,
                  emailType: formEmailType,
                })
              }
              className="bg-[#286cf0] hover:bg-[#1f5ad1] text-white"
            >
              <Send className="size-3.5 mr-1.5" />
              Send Email
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AdminShell>
  );
}

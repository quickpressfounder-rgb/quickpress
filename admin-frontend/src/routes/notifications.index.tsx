import { useMemo, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bell,
  Building2,
  CheckCircle2,
  Download,
  History,
  MapPin,
  Megaphone,
  MessageSquare,
  RefreshCw,
  Send,
  ShieldCheck,
  Smartphone,
  Tag,
  Truck,
  Users,
} from "lucide-react";
import { toast } from "sonner";

import { AdminShell } from "../components/AdminShell";
import {
  AdaptiveDistributionChart,
  RevenueAreaChart,
} from "../components/AdminCharts";
import { StatusPill } from "../components/AdminUI";
import {
  PanelCard,
  PageHeaderBar,
  ScopedFilterBar,
  TappableKpiTile,
} from "../components/layout/PagePrimitives";
import {
  DEFAULT_TARGETING_STATE,
  RecipientTargetSelector,
  type TargetingState,
} from "../components/messaging/RecipientTargetSelector";
import { AnimatedCounter } from "../components/ui/AnimatedCounter";
import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import { Label } from "@/shared/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/ui/select";
import { Switch } from "@/shared/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/shared/ui/tabs";
import { Textarea } from "@/shared/ui/textarea";
import {
  bootstrapWhatsAppTemplates,
  fetchNotificationsCommand,
  fetchOmniSettings,
  fetchOmniStats,
  fetchSmsLogs,
  fetchWhatsAppLogs,
  fetchWhatsAppTemplates,
  sendAdminSms,
  sendAdminWhatsApp,
  sendAdminWhatsAppBroadcast,
  sendBroadcast,
  sendTestPush,
  updateOmniSettings,
} from "../api/notifications";
import { exportCsvData } from "../lib/crm-pdf-export";
import { adminHead } from "../lib/head";
import { requireAdminSession } from "../lib/require-admin-session";

export const Route = createFileRoute("/notifications/")({
  beforeLoad: requireAdminSession,
  ssr: false,
  head: () =>
    adminHead(
      "Notifications & Broadcast Hub",
      "Multi-role push, offers, notices, WhatsApp, SMS and sender activity audit."
    ),
  component: NotificationsHubPage,
});

const MESSAGE_PRESETS = [
  {
    key: "first_time_offer",
    label: "First-Time Customer Offer",
    audience: "customer" as const,
    customerType: "first_time",
    category: "Offer",
    title: "Flat 30% Off on Your Second Order",
    body: "Complete another doorstep pickup within 48 hours and enjoy 30% savings on Wash & Fold or Steam Press.",
    couponCode: "SECOND30",
    deepLink: "/offers",
  },
  {
    key: "repeat_loyalty",
    label: "Repeat Customer Offer",
    audience: "customer" as const,
    customerType: "repeat_customers",
    category: "Promotional",
    title: "Priority Member Privilege: Free Express Pickup",
    body: "As a repeat QuickPress patron, unlock zero-fee express 15-min doorstep pickup on orders above ₹249.",
    couponCode: "VIPFREE",
    deepLink: "/schedule",
  },
  {
    key: "partner_notice",
    label: "Partner SLA & Inspection Notice",
    audience: "partner" as const,
    customerType: "all",
    category: "Notice",
    title: "Mandatory Barcode Tagging & 24h Turnaround SLA",
    body: "Ensure every garment inspection photo and piece count is logged inside QuickPress Partner before handing off to Captain.",
    couponCode: "",
    deepLink: "/orders",
  },
  {
    key: "captain_surge",
    label: "Captain Peak Bonus Alert",
    audience: "rider" as const,
    customerType: "all",
    category: "Alert",
    title: "Peak Zone Incentive: Extra ₹25 Per Completed Trip",
    body: "High pickup demand active across evening slots. Complete trips with verified handover OTP for instant wallet credit.",
    couponCode: "",
    deepLink: "/earnings",
  },
  {
    key: "all_announcement",
    label: "All-Network Announcement",
    audience: "all" as const,
    customerType: "all",
    category: "Announcement",
    title: "QuickPress Scheduled Maintenance & Service Advisory",
    body: "Our garment care hubs and delivery network are operating on extended hours today to clear weekend express volume.",
    couponCode: "",
    deepLink: "/",
  },
];

function formatDateTimeIst(iso?: string): string {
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

function NotificationsHubPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  // Top Scoped Filter Bar state
  const [timeframe, setTimeframe] = useState("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [audienceFilter, setAudienceFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [cityFilter, setCityFilter] = useState("all");
  const [searchQ, setSearchQ] = useState("");

  // Active Tab
  const [activeTab, setActiveTab] = useState<
    "compose" | "campaigns" | "gateways" | "activity_log"
  >("compose");
  const [distMode, setDistMode] = useState<"ring" | "bar">("ring");

  // Multi-role / Individual / Area-wise Targeting State
  const [targeting, setTargeting] = useState<TargetingState>(DEFAULT_TARGETING_STATE);
  const [targetSummary, setTargetSummary] = useState<{
    totalMatched: number;
    effectiveCount: number;
    roleCounts: Record<string, number>;
  }>({ totalMatched: 0, effectiveCount: 0, roleCounts: {} });

  // Notification Broadcast Form State
  const [form, setForm] = useState({
    category: "Promotional",
    channel: "All Channels",
    priority: "normal",
    title: "",
    body: "",
    couponCode: "",
    deepLink: "/offers",
    imageUrl: "",
  });

  // Direct FCM Device Tester State
  const [fcmForm, setFcmForm] = useState({
    phone: "",
    fcmToken: "",
    title: "QuickPress Express Dispatch Update",
    body: "Your pickup request is confirmed. Captain is arriving within 15 minutes.",
    url: "/orders",
    isUrgent: false,
  });
  const [fcmResult, setFcmResult] = useState<Record<string, any> | null>(null);

  // WhatsApp & SMS State
  const [waMode, setWaMode] = useState<"single" | "bulk">("single");
  const [waSingle, setWaSingle] = useState({
    toPhone: "",
    recipientName: "Valued Patron",
    templateName: "clothes_inspected",
    messageBody:
      "Your garment inspection has been completed at the QuickPress hub. Pieces counted and tagged safely.",
    orderId: "",
  });
  const [waBulk, setWaBulk] = useState({
    audience: "all",
    city: "all",
    segment: "all",
    templateName: "quickpress_announcement",
    title: "QuickPress Offer & Update",
    messageBody: "Get flat ₹50 off on Dry Clean pickups scheduled today.",
    couponCode: "",
    customPhones: "",
  });
  const [waSearch, setWaSearch] = useState("");
  const [smsForm, setSmsForm] = useState({
    toPhone: "",
    message: "QuickPress Alert: Your express order is ready for doorstep delivery.",
    purpose: "operational_alert",
  });
  const [smsSearch, setSmsSearch] = useState("");

  // Primary Command Query
  const cmdQuery = useQuery({
    queryKey: [
      "admin",
      "notifications-command",
      timeframe,
      dateFrom,
      dateTo,
      audienceFilter,
      categoryFilter,
      cityFilter,
      searchQ,
    ],
    queryFn: () =>
      fetchNotificationsCommand({
        timeframe,
        dateFrom: timeframe === "custom" ? dateFrom : "",
        dateTo: timeframe === "custom" ? dateTo : "",
        audience: audienceFilter,
        category: categoryFilter,
        city: cityFilter,
        q: searchQ,
      }),
    placeholderData: keepPreviousData,
  });

  const omniStatsQuery = useQuery({
    queryKey: ["admin", "omni-stats"],
    queryFn: fetchOmniStats,
    enabled: activeTab === "gateways",
  });
  const omniSettingsQuery = useQuery({
    queryKey: ["admin", "omni-settings"],
    queryFn: fetchOmniSettings,
    enabled: activeTab === "gateways",
  });
  const waTemplatesQuery = useQuery({
    queryKey: ["admin", "whatsapp-templates"],
    queryFn: fetchWhatsAppTemplates,
    enabled: activeTab === "gateways",
  });
  const waLogsQuery = useQuery({
    queryKey: ["admin", "whatsapp-logs", waSearch],
    queryFn: () => fetchWhatsAppLogs(60, "all", waSearch),
    enabled: activeTab === "gateways",
  });
  const smsLogsQuery = useQuery({
    queryKey: ["admin", "sms-logs", smsSearch],
    queryFn: () => fetchSmsLogs(60, "all", smsSearch),
    enabled: activeTab === "gateways",
  });

  // Mutations
  const broadcastMutation = useMutation({
    mutationFn: sendBroadcast,
    onSuccess: (res) => {
      toast.success(
        `Broadcast sent to ${res.reached} recipient(s) by ${res.sentByName || "Admin"}.`
      );
      setForm((prev) => ({ ...prev, title: "", body: "", couponCode: "" }));
      if (targeting.mode === "individual") {
        setTargeting((prev) => ({ ...prev, selectedIds: [] }));
      }
      queryClient.invalidateQueries({ queryKey: ["admin", "notifications-command"] });
      queryClient.invalidateQueries({ queryKey: ["messaging-target-preview"] });
    },
    onError: (err: any) => {
      toast.error(err?.message || "Failed to transmit notification broadcast.");
    },
  });

  const testPushMutation = useMutation({
    mutationFn: sendTestPush,
    onSuccess: (res) => {
      setFcmResult(res);
      toast.success(res.message || "Test push processed.");
    },
    onError: (err: any) => {
      toast.error(err?.message || "Test push failed.");
    },
  });

  const sendWaSingleMutation = useMutation({
    mutationFn: sendAdminWhatsApp,
    onSuccess: () => {
      toast.success("WhatsApp message queued & logged in activity audit.");
      queryClient.invalidateQueries({ queryKey: ["admin", "whatsapp-logs"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "notifications-command"] });
    },
    onError: (err: any) => toast.error(err?.message || "Failed to send WhatsApp."),
  });

  const sendWaBulkMutation = useMutation({
    mutationFn: sendAdminWhatsAppBroadcast,
    onSuccess: (res) => {
      toast.success(
        `WhatsApp mass blast: ${res.sent}/${res.total} delivered${res.failed ? ` (${res.failed} failed)` : ""}.`
      );
      queryClient.invalidateQueries({ queryKey: ["admin", "whatsapp-logs"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "notifications-command"] });
    },
    onError: (err: any) => toast.error(err?.message || "Bulk WhatsApp failed."),
  });

  const bootstrapWaMutation = useMutation({
    mutationFn: bootstrapWhatsAppTemplates,
    onSuccess: (res) => {
      if (!res.ok) {
        toast.error(res.error || "Meta WABA credentials missing on server.");
        return;
      }
      const okCount = res.results.filter((r) => r.ok).length;
      toast.success(`Synced ${okCount}/${res.results.length} Meta WABA templates.`);
      queryClient.invalidateQueries({ queryKey: ["admin", "whatsapp-templates"] });
    },
    onError: (err: any) => toast.error(err?.message || "Template sync failed."),
  });

  const sendSmsMutation = useMutation({
    mutationFn: sendAdminSms,
    onSuccess: () => {
      toast.success("SMS transmitted & audited.");
      queryClient.invalidateQueries({ queryKey: ["admin", "sms-logs"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "notifications-command"] });
    },
    onError: (err: any) => toast.error(err?.message || "SMS dispatch failed."),
  });

  const updateOmniMutation = useMutation({
    mutationFn: updateOmniSettings,
    onSuccess: () => {
      toast.success("Gateway rule updated.");
      queryClient.invalidateQueries({ queryKey: ["admin", "omni-settings"] });
    },
    onError: () => toast.error("Failed to update gateway setting."),
  });

  const data = cmdQuery.data;
  const summary = data?.summary;
  const campaignsList = data?.campaigns ?? [];
  const activityLogs = data?.activityLogs ?? [];
  const areaStats = data?.areaStats ?? [];
  const cities = data?.facets?.cities ?? [];

  const dailyChartData = useMemo(
    () =>
      (data?.charts?.dailySeries ?? []).map((d) => ({
        label: d.date.slice(5),
        value: Number(d.recipients || 0),
        secondary: Number(d.campaigns || 0),
      })),
    [data?.charts?.dailySeries]
  );

  const categoryChartData = useMemo(
    () =>
      (data?.charts?.categoryDistribution ?? []).map((d) => ({
        label: d.label,
        value: Number(d.value || 0),
      })),
    [data?.charts?.categoryDistribution]
  );

  const applyPreset = (preset: (typeof MESSAGE_PRESETS)[number]) => {
    setTargeting({
      ...DEFAULT_TARGETING_STATE,
      audience: preset.audience,
      customerType: preset.customerType,
    });
    setForm((prev) => ({
      ...prev,
      category: preset.category,
      title: preset.title,
      body: preset.body,
      couponCode: preset.couponCode,
      deepLink: preset.deepLink,
    }));
    toast.success(`Loaded preset: ${preset.label}`);
  };

  const handleDispatchNotification = () => {
    if (!form.title.trim() || !form.body.trim()) {
      toast.error("Please enter both notification title and message body.");
      return;
    }
    if (targeting.mode === "individual" && targeting.selectedIds.length === 0) {
      toast.error("Pick at least 1 recipient from the list, or switch to Bulk / Area mode.");
      return;
    }

    const audiences =
      targeting.audience === "all"
        ? ["customer", "partner", "rider"]
        : [targeting.audience];
    const audienceLabel =
      targeting.audience === "all"
        ? "All Users"
        : targeting.audience === "customer"
        ? "Customers"
        : targeting.audience === "partner"
        ? "Partners"
        : "Riders";

    broadcastMutation.mutate({
      title: form.title.trim(),
      body: form.body.trim(),
      audience: audienceLabel,
      audiences,
      ...(targeting.mode === "individual" && targeting.selectedIds.length > 0
        ? { recipientIds: targeting.selectedIds }
        : {}),
      channel: form.channel,
      category: form.category,
      city: targeting.city,
      pincode: targeting.pincode,
      area: targeting.area.trim() || "all",
      segment: targeting.customerType,
      partnerType: targeting.partnerType,
      riderType: targeting.riderType,
      ...(form.couponCode.trim() ? { couponCode: form.couponCode.trim().toUpperCase() } : {}),
      ...(form.deepLink.trim() ? { deepLink: form.deepLink.trim() } : {}),
      ...(form.imageUrl.trim() ? { imageUrl: form.imageUrl.trim() } : {}),
      priority: form.priority,
    });
  };

  const handleResetFilters = () => {
    setTimeframe("all");
    setDateFrom("");
    setDateTo("");
    setAudienceFilter("all");
    setCategoryFilter("all");
    setCityFilter("all");
    setSearchQ("");
  };

  const hasActiveFilters =
    timeframe !== "all" ||
    audienceFilter !== "all" ||
    categoryFilter !== "all" ||
    cityFilter !== "all" ||
    searchQ.trim() !== "";

  return (
    <AdminShell
      title="Notifications & Broadcast Hub"
      subtitle="Multi-role push, offers, notices, WhatsApp, SMS and sender audit"
    >
      <div className="space-y-6 pb-10">
        <PageHeaderBar
          eyebrow="OMNI-CHANNEL MESSAGING"
          title="Push, WhatsApp & SMS Notification Command"
          dateLabel={data?.todayIst ? `IST ${data.todayIst}` : ""}
          actions={
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  exportCsvData(
                    "notifications_activity_audit",
                    activityLogs.map((a) => ({
                      timestamp: a.createdAt,
                      sentBy: a.sentByName,
                      sentByEmail: a.sentByEmail,
                      action: a.actionType,
                      category: a.category,
                      audiences: (a.audiences || []).join("|"),
                      target: a.targetSummary,
                      title: a.title,
                      recipients: a.recipientCount,
                      delivered: a.deliveredCount,
                      failed: a.failedCount,
                    }))
                  )
                }
                disabled={activityLogs.length === 0}
                className="h-8 border-[#d5d7da] bg-white text-xs text-[#171717]"
              >
                <Download className="size-3.5 mr-1.5" />
                Export Audit CSV
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => cmdQuery.refetch()}
                className="h-8 border-[#d5d7da] bg-white text-xs text-[#171717]"
              >
                <RefreshCw className={`size-3.5 mr-1.5 ${cmdQuery.isFetching ? "animate-spin" : ""}`} />
                Refresh
              </Button>
            </div>
          }
        />

        {/* Single-line Scoped Filter Toolbar */}
        <ScopedFilterBar
          singleLine
          showReset={hasActiveFilters}
          onReset={handleResetFilters}
        >
          <Select value={timeframe} onValueChange={setTimeframe}>
            <SelectTrigger className="h-8 w-[128px] border-[#d5d7da] bg-white text-xs text-[#171717]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Time</SelectItem>
              <SelectItem value="today">Today (IST)</SelectItem>
              <SelectItem value="7d">Last 7 Days</SelectItem>
              <SelectItem value="30d">Last 30 Days</SelectItem>
              <SelectItem value="custom">Custom Dates</SelectItem>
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
            <SelectTrigger className="h-8 w-[136px] border-[#d5d7da] bg-white text-xs text-[#171717]">
              <SelectValue placeholder="Audience" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Audiences</SelectItem>
              <SelectItem value="customer">Customers</SelectItem>
              <SelectItem value="partner">Partners</SelectItem>
              <SelectItem value="rider">Riders / Captains</SelectItem>
            </SelectContent>
          </Select>

          <Select value={categoryFilter} onValueChange={setCategoryFilter}>
            <SelectTrigger className="h-8 w-[142px] border-[#d5d7da] bg-white text-xs text-[#171717]">
              <SelectValue placeholder="Category" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Types</SelectItem>
              <SelectItem value="Promotional">Promotional</SelectItem>
              <SelectItem value="Offer">Offer / Coupon</SelectItem>
              <SelectItem value="Announcement">Announcement</SelectItem>
              <SelectItem value="Notice">Official Notice</SelectItem>
              <SelectItem value="Alert">Operational Alert</SelectItem>
            </SelectContent>
          </Select>

          <Select value={cityFilter} onValueChange={setCityFilter}>
            <SelectTrigger className="h-8 w-[134px] border-[#d5d7da] bg-white text-xs text-[#171717]">
              <SelectValue placeholder="All Cities" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Cities</SelectItem>
              {cities.map((c) => (
                <SelectItem key={c} value={c}>
                  {c}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Input
            value={searchQ}
            onChange={(e) => setSearchQ(e.target.value)}
            placeholder="Search title, sender admin, city, PIN..."
            className="h-8 min-w-[180px] flex-1 border-[#d5d7da] bg-white text-xs"
          />
        </ScopedFilterBar>

        {/* 6 Tappable Eyris KPI Tiles */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3.5">
          <TappableKpiTile
            label="Today Dispatched"
            value={<AnimatedCounter value={summary?.todaySent ?? 0} format="number" />}
            subtext={`${summary?.totalCampaigns ?? 0} campaigns in scope`}
            icon={<Send className="size-4" />}
            tone="primary"
            onClick={() =>
              navigate({ to: "/notifications/kpi/$kpiKey", params: { kpiKey: "today_sent" } })
            }
          />
          <TappableKpiTile
            label="Customer Messages"
            value={<AnimatedCounter value={summary?.customerMessages ?? 0} format="number" />}
            subtext={`${summary?.audienceDirectoryCounts?.firstTimeCustomers ?? 0} 1st-time · ${summary?.audienceDirectoryCounts?.repeatCustomers ?? 0} repeat`}
            icon={<Users className="size-4" />}
            onClick={() =>
              navigate({
                to: "/notifications/kpi/$kpiKey",
                params: { kpiKey: "customer_messages" },
              })
            }
          />
          <TappableKpiTile
            label="Partner Messages"
            value={<AnimatedCounter value={summary?.partnerMessages ?? 0} format="number" />}
            subtext={`${summary?.audienceDirectoryCounts?.partners ?? 0} active & onboarded stores`}
            icon={<Building2 className="size-4" />}
            onClick={() =>
              navigate({
                to: "/notifications/kpi/$kpiKey",
                params: { kpiKey: "partner_messages" },
              })
            }
          />
          <TappableKpiTile
            label="Rider / Captain Alerts"
            value={<AnimatedCounter value={summary?.riderMessages ?? 0} format="number" />}
            subtext={`${summary?.audienceDirectoryCounts?.riders ?? 0} Captains & Own-Fleet`}
            icon={<Truck className="size-4" />}
            onClick={() =>
              navigate({
                to: "/notifications/kpi/$kpiKey",
                params: { kpiKey: "rider_messages" },
              })
            }
          />
          <TappableKpiTile
            label="Offers & Announcements"
            value={<AnimatedCounter value={summary?.offersAndAnnouncements ?? 0} format="number" />}
            subtext="Promo, coupon & official blasts"
            icon={<Megaphone className="size-4" />}
            onClick={() =>
              navigate({
                to: "/notifications/kpi/$kpiKey",
                params: { kpiKey: "offers_announcements" },
              })
            }
          />
          <TappableKpiTile
            label="Delivery Health"
            value={<AnimatedCounter value={summary?.deliveryRate ?? 100} format="percent" />}
            subtext={`${summary?.failedCount ?? 0} gateway failures logged`}
            icon={<CheckCircle2 className="size-4" />}
            tone={(summary?.failedCount ?? 0) > 0 ? "danger" : "default"}
            onClick={() =>
              navigate({
                to: "/notifications/kpi/$kpiKey",
                params: { kpiKey: "delivery_health" },
              })
            }
          />
        </div>

        {/* Main Workspace Tabs */}
        <Tabs
          value={activeTab}
          onValueChange={(v) => setActiveTab(v as any)}
          className="space-y-4"
        >
          <TabsList className="h-auto w-full flex-wrap justify-start gap-1 rounded-lg border border-[#e5e5e5] bg-white p-1">
            <TabsTrigger value="compose" className="text-xs font-medium px-3 py-1.5">
              <Bell className="size-3.5 mr-1.5" />
              Compose &amp; Target
            </TabsTrigger>
            <TabsTrigger value="campaigns" className="text-xs font-medium px-3 py-1.5">
              <MapPin className="size-3.5 mr-1.5" />
              Campaigns &amp; Area Offers ({campaignsList.length})
            </TabsTrigger>
            <TabsTrigger value="gateways" className="text-xs font-medium px-3 py-1.5">
              <MessageSquare className="size-3.5 mr-1.5" />
              WhatsApp &amp; SMS Gateways
            </TabsTrigger>
            <TabsTrigger value="activity_log" className="text-xs font-medium px-3 py-1.5">
              <History className="size-3.5 mr-1.5" />
              Admin Activity Audit ({activityLogs.length})
            </TabsTrigger>
          </TabsList>

          {/* TAB 1: COMPOSE & MULTI-ROLE / INDIVIDUAL / AREA TARGETING */}
          <TabsContent value="compose" className="space-y-5">
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
              {/* Left Column: Targeting + Broadcast Form (7 cols) */}
              <div className="xl:col-span-7 space-y-5">
                <PanelCard
                  title="Multi-Role & Area Notification Composer"
                  icon={<Send className="size-4 text-[#286cf0]" />}
                  actions={
                    <span className="rounded-md border border-[#286cf0]/25 bg-[#286cf0]/10 px-2 py-0.5 text-[11px] font-semibold text-[#286cf0]">
                      Reach: {targetSummary.effectiveCount} recipient(s)
                    </span>
                  }
                >
                  <div className="space-y-4">
                    {/* Quick Presets */}
                    <div>
                      <Label className="text-[11px] font-semibold uppercase tracking-wider text-[#717680] block mb-1.5">
                        Operational &amp; Offer Presets
                      </Label>
                      <div className="flex flex-wrap gap-1.5">
                        {MESSAGE_PRESETS.map((p) => (
                          <button
                            key={p.key}
                            type="button"
                            onClick={() => applyPreset(p)}
                            className="rounded-md border border-[#e5e5e5] bg-[#fafafa] px-2.5 py-1 text-[11px] font-medium text-[#171717] hover:border-[#286cf0]/40 hover:bg-[#286cf0]/5 cursor-pointer transition-colors"
                          >
                            {p.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Unified Target Picker (Bulk Area/Segment OR Individual Multi-Select) */}
                    <RecipientTargetSelector
                      channelMode="notification"
                      value={targeting}
                      onChange={setTargeting}
                      onResolvedSummary={(s) =>
                        setTargetSummary({
                          totalMatched: s.totalMatched,
                          effectiveCount: s.effectiveCount,
                          roleCounts: s.roleCounts,
                        })
                      }
                    />

                    {/* Message Classification & Delivery Channel */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <Label className="text-xs font-medium text-[#171717]">Message Type</Label>
                        <Select
                          value={form.category}
                          onValueChange={(v) => setForm((prev) => ({ ...prev, category: v }))}
                        >
                          <SelectTrigger className="mt-1 h-9 border-[#d5d7da] bg-white text-xs">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="Promotional">Promotional</SelectItem>
                            <SelectItem value="Offer">Offer / Coupon</SelectItem>
                            <SelectItem value="Announcement">Announcement</SelectItem>
                            <SelectItem value="Notice">Official Notice</SelectItem>
                            <SelectItem value="Alert">Operational Alert</SelectItem>
                            <SelectItem value="Operational">Operational Update</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>

                      <div>
                        <Label className="text-xs font-medium text-[#171717]">Delivery Channel</Label>
                        <Select
                          value={form.channel}
                          onValueChange={(v) => setForm((prev) => ({ ...prev, channel: v }))}
                        >
                          <SelectTrigger className="mt-1 h-9 border-[#d5d7da] bg-white text-xs">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="All Channels">All Channels (Push + In-App)</SelectItem>
                            <SelectItem value="FCM Mobile Push">FCM &amp; WebPush Only</SelectItem>
                            <SelectItem value="In-App Feed">In-App Inbox Only</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>

                      <div>
                        <Label className="text-xs font-medium text-[#171717]">Priority</Label>
                        <Select
                          value={form.priority}
                          onValueChange={(v) => setForm((prev) => ({ ...prev, priority: v }))}
                        >
                          <SelectTrigger className="mt-1 h-9 border-[#d5d7da] bg-white text-xs">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="normal">Standard Priority</SelectItem>
                            <SelectItem value="high">High / Sound Alert</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>

                    {/* Title, Coupon & DeepLink */}
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                      <div className="sm:col-span-6">
                        <Label className="text-xs font-medium text-[#171717]">
                          Notification Headline *
                        </Label>
                        <Input
                          value={form.title}
                          onChange={(e) => setForm((prev) => ({ ...prev, title: e.target.value }))}
                          placeholder="e.g. Weekend Express Offer: 25% Off"
                          className="mt-1 h-9 border-[#d5d7da] bg-white text-xs"
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <Label className="text-xs font-medium text-[#171717]">
                          Promo / Coupon Code
                        </Label>
                        <Input
                          value={form.couponCode}
                          onChange={(e) =>
                            setForm((prev) => ({
                              ...prev,
                              couponCode: e.target.value.toUpperCase(),
                            }))
                          }
                          placeholder="e.g. WASH25"
                          className="mt-1 h-9 border-[#d5d7da] bg-white font-mono text-xs uppercase"
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <Label className="text-xs font-medium text-[#171717]">App Route</Label>
                        <Input
                          value={form.deepLink}
                          onChange={(e) =>
                            setForm((prev) => ({ ...prev, deepLink: e.target.value }))
                          }
                          placeholder="/offers"
                          className="mt-1 h-9 border-[#d5d7da] bg-white font-mono text-xs"
                        />
                      </div>
                    </div>

                    {/* Body */}
                    <div>
                      <Label className="text-xs font-medium text-[#171717]">
                        Message Content *
                      </Label>
                      <Textarea
                        rows={4}
                        value={form.body}
                        onChange={(e) => setForm((prev) => ({ ...prev, body: e.target.value }))}
                        placeholder="Write clear factual announcement, offer validity, or operational notice..."
                        className="mt-1 border-[#d5d7da] bg-white text-xs leading-relaxed"
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-[#e5e5e5]">
                      <div className="text-[11px] text-[#717680]">
                        Dispatches are saved to in-app inboxes, pushed via FCM, and logged with your Admin identity.
                      </div>
                      <Button
                        type="button"
                        onClick={handleDispatchNotification}
                        disabled={broadcastMutation.isPending}
                        className="h-9 bg-[#286cf0] hover:bg-[#1f5ad1] text-white text-xs font-medium px-4"
                      >
                        <Send className="size-3.5 mr-1.5" />
                        {broadcastMutation.isPending
                          ? "Dispatching..."
                          : targeting.mode === "individual"
                          ? `Send to ${targeting.selectedIds.length} Selected`
                          : `Send to ${targetSummary.effectiveCount} Matched`}
                      </Button>
                    </div>
                  </div>
                </PanelCard>
              </div>

              {/* Right Column: Live Device Preview + Direct FCM Tester (5 cols) */}
              <div className="xl:col-span-5 space-y-5">
                <PanelCard
                  title="Live Recipient Card Preview"
                  icon={<Smartphone className="size-4 text-[#717680]" />}
                >
                  <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-4 space-y-3">
                    <div className="flex items-center justify-between text-[11px] text-[#717680]">
                      <span className="font-semibold text-[#171717] flex items-center gap-1.5">
                        <Bell className="size-3.5 text-[#286cf0]" /> QuickPress
                      </span>
                      <span>Just now</span>
                    </div>
                    <div className="rounded-lg border border-[#e5e5e5] bg-white p-3.5 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="rounded border border-[#286cf0]/25 bg-[#286cf0]/10 px-1.5 py-0.5 text-[10px] font-semibold text-[#286cf0]">
                          {form.category}
                        </span>
                        <span className="text-[10px] text-[#717680]">
                          {targeting.audience === "all"
                            ? "All Roles"
                            : targeting.audience.toUpperCase()}
                          {targeting.city !== "all" ? ` · ${targeting.city}` : ""}
                          {targeting.pincode !== "all" ? ` (${targeting.pincode})` : ""}
                        </span>
                      </div>
                      <p className="text-sm font-semibold text-[#171717]">
                        {form.title || "Notification headline appears here"}
                      </p>
                      <p className="text-xs text-[#717680] leading-relaxed whitespace-pre-wrap">
                        {form.body ||
                          "Select a preset or compose your promotional offer, announcement, or operational notice on the left."}
                      </p>
                      {form.couponCode ? (
                        <div className="pt-1 flex items-center gap-1.5">
                          <Tag className="size-3 text-[#05ac5f]" />
                          <span className="rounded border border-[#05ac5f]/30 bg-[#05ac5f]/10 px-2 py-0.5 font-mono text-[11px] font-semibold text-[#048a4c]">
                            CODE: {form.couponCode}
                          </span>
                        </div>
                      ) : null}
                    </div>
                  </div>
                </PanelCard>

                <PanelCard
                  title="Direct Device FCM / WebPush Tester"
                  icon={<ShieldCheck className="size-4 text-[#05ac5f]" />}
                >
                  <div className="space-y-3 text-xs">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <Label className="text-xs font-medium text-[#171717]">
                          User Phone (10 digits)
                        </Label>
                        <Input
                          value={fcmForm.phone}
                          onChange={(e) =>
                            setFcmForm((prev) => ({ ...prev, phone: e.target.value }))
                          }
                          placeholder="e.g. 9258730561"
                          className="mt-1 h-8 border-[#d5d7da] bg-white text-xs"
                        />
                      </div>
                      <div>
                        <Label className="text-xs font-medium text-[#171717]">
                          Target Route URL
                        </Label>
                        <Input
                          value={fcmForm.url}
                          onChange={(e) =>
                            setFcmForm((prev) => ({ ...prev, url: e.target.value }))
                          }
                          placeholder="/orders"
                          className="mt-1 h-8 border-[#d5d7da] bg-white font-mono text-xs"
                        />
                      </div>
                    </div>
                    <div>
                      <Label className="text-xs font-medium text-[#171717]">
                        Or Direct FCM Token (Optional)
                      </Label>
                      <Input
                        value={fcmForm.fcmToken}
                        onChange={(e) =>
                          setFcmForm((prev) => ({ ...prev, fcmToken: e.target.value }))
                        }
                        placeholder="Paste device registration token"
                        className="mt-1 h-8 border-[#d5d7da] bg-white font-mono text-xs"
                      />
                    </div>
                    <div>
                      <Label className="text-xs font-medium text-[#171717]">Test Headline</Label>
                      <Input
                        value={fcmForm.title}
                        onChange={(e) =>
                          setFcmForm((prev) => ({ ...prev, title: e.target.value }))
                        }
                        className="mt-1 h-8 border-[#d5d7da] bg-white text-xs"
                      />
                    </div>
                    <div className="flex items-center justify-between pt-1">
                      <label className="flex items-center gap-2 text-xs text-[#717680] cursor-pointer">
                        <Switch
                          checked={fcmForm.isUrgent}
                          onCheckedChange={(v) =>
                            setFcmForm((prev) => ({ ...prev, isUrgent: v }))
                          }
                        />
                        High-priority wake alert
                      </label>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={testPushMutation.isPending}
                        onClick={() => testPushMutation.mutate(fcmForm)}
                        className="h-8 border-[#d5d7da] bg-white text-xs text-[#171717]"
                      >
                        Send Test Push
                      </Button>
                    </div>
                    {fcmResult ? (
                      <div className="rounded-md border border-[#e5e5e5] bg-[#fafafa] p-2.5 text-[11px] text-[#717680]">
                        {fcmResult["message"]} · FCM: {fcmResult["fcmSentCount"] ?? 0} · WebPush:{" "}
                        {fcmResult["webpushSentCount"] ?? 0}
                      </div>
                    ) : null}
                  </div>
                </PanelCard>
              </div>
            </div>
          </TabsContent>

          {/* TAB 2: CAMPAIGNS, AREA BREAKDOWN & ANALYTICS */}
          <TabsContent value="campaigns" className="space-y-5">
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
              <PanelCard title="Daily Notification Reach Volume" className="xl:col-span-7">
                <RevenueAreaChart
                  data={dailyChartData}
                  loading={cmdQuery.isLoading && !data}
                />
              </PanelCard>

              <PanelCard
                title="Dispatch Mix by Message Type"
                className="xl:col-span-5"
                actions={
                  <div className="inline-flex rounded-lg border border-[#e5e5e5] bg-[#f5f5f5] p-0.5 text-[11px] font-medium">
                    <button
                      type="button"
                      onClick={() => setDistMode("ring")}
                      className={`rounded-md px-2 py-0.5 cursor-pointer ${
                        distMode === "ring" ? "bg-white text-[#171717]" : "text-[#717680]"
                      }`}
                    >
                      Ring
                    </button>
                    <button
                      type="button"
                      onClick={() => setDistMode("bar")}
                      className={`rounded-md px-2 py-0.5 cursor-pointer ${
                        distMode === "bar" ? "bg-white text-[#171717]" : "text-[#717680]"
                      }`}
                    >
                      Bar
                    </button>
                  </div>
                }
              >
                <AdaptiveDistributionChart
                  data={categoryChartData}
                  loading={cmdQuery.isLoading && !data}
                  mode={distMode}
                  centerLabel="Messages"
                  valueFormat="number"
                />
              </PanelCard>
            </div>

            {/* Real City & Pincode Reach Matrix (1-click Area Offer target) */}
            <PanelCard title={`Territory & Pincode Reach (${areaStats.length} zones)`}>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#e5e5e5] text-[11px] font-medium text-[#717680]">
                    <tr>
                      <th className="py-2.5 pr-4">City / Zone</th>
                      <th className="py-2.5 pr-4">Serviceable Pincodes</th>
                      <th className="py-2.5 pr-4">Customers</th>
                      <th className="py-2.5 pr-4">Partners</th>
                      <th className="py-2.5 pr-4">Riders</th>
                      <th className="py-2.5 pr-4">Campaigns</th>
                      <th className="py-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#e5e5e5]">
                    {areaStats.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-6 text-center text-[#717680]">
                          No area telemetry available yet.
                        </td>
                      </tr>
                    ) : (
                      areaStats.map((area) => (
                        <tr key={area.city} className="hover:bg-[#fafafa]">
                          <td className="py-2.5 pr-4 font-semibold text-[#171717]">
                            {area.city}
                          </td>
                          <td className="py-2.5 pr-4 font-mono text-[11px] text-[#717680]">
                            {(area.pincodes || []).slice(0, 6).join(", ") || "—"}
                          </td>
                          <td className="py-2.5 pr-4 tabular-nums">{area.customersCount ?? 0}</td>
                          <td className="py-2.5 pr-4 tabular-nums">{area.partnersCount ?? 0}</td>
                          <td className="py-2.5 pr-4 tabular-nums">{area.ridersCount ?? 0}</td>
                          <td className="py-2.5 pr-4 tabular-nums">{area.campaignsCount}</td>
                          <td className="py-2.5 text-right">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={area.city === "Unassigned Area"}
                              onClick={() => {
                                setTargeting({
                                  ...DEFAULT_TARGETING_STATE,
                                  city: area.city,
                                });
                                setForm((prev) => ({ ...prev, category: "Offer" }));
                                setActiveTab("compose");
                                toast.info(`Pre-selected offer target: ${area.city}`);
                              }}
                              className="h-7 border-[#d5d7da] bg-white text-[11px] text-[#171717]"
                            >
                              Target Area Offer
                            </Button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </PanelCard>

            {/* Broadcast Campaigns Table */}
            <PanelCard title={`Broadcast Campaigns (${campaignsList.length})`}>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#e5e5e5] text-[11px] font-medium text-[#717680]">
                    <tr>
                      <th className="py-2.5 pr-4">Headline &amp; Message</th>
                      <th className="py-2.5 pr-4">Audience &amp; Area</th>
                      <th className="py-2.5 pr-4">Type &amp; Channel</th>
                      <th className="py-2.5 pr-4">Sent By Admin</th>
                      <th className="py-2.5 pr-4">Reach</th>
                      <th className="py-2.5 pr-4">Time (IST)</th>
                      <th className="py-2.5 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#e5e5e5]">
                    {campaignsList.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-8 text-center text-[#717680]">
                          No campaigns match the current filters.
                        </td>
                      </tr>
                    ) : (
                      campaignsList.map((c: Record<string, any>) => (
                        <tr key={c["id"] || c["_id"]} className="hover:bg-[#fafafa]">
                          <td className="py-2.5 pr-4 max-w-xs">
                            <p className="font-semibold text-[#171717] truncate">
                              {c["title"] || "Announcement"}
                            </p>
                            <p className="text-[11px] text-[#717680] truncate">
                              {c["message"] || ""}
                            </p>
                            {c["couponCode"] ? (
                              <span className="mt-1 inline-block rounded border border-[#e5e5e5] bg-[#fafafa] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#171717]">
                                {c["couponCode"]}
                              </span>
                            ) : null}
                          </td>
                          <td className="py-2.5 pr-4 text-[11px]">
                            <p className="font-medium text-[#171717]">{c["audience"] || "All"}</p>
                            <p className="text-[#717680]">
                              {c["city"] && c["city"] !== "all" ? c["city"] : "All Cities"}
                              {c["pincode"] && c["pincode"] !== "all" ? ` · PIN ${c["pincode"]}` : ""}
                              {c["segment"] && c["segment"] !== "all" ? ` · ${c["segment"]}` : ""}
                            </p>
                          </td>
                          <td className="py-2.5 pr-4 text-[11px]">
                            <span className="font-medium text-[#171717]">
                              {c["category"] || "Promotional"}
                            </span>
                            <div className="text-[#717680]">{c["channel"] || "All Channels"}</div>
                          </td>
                          <td className="py-2.5 pr-4 text-[11px]">
                            <p className="font-medium text-[#171717]">
                              {c["sentByName"] || "System"}
                            </p>
                            <p className="text-[#717680] truncate max-w-[140px]">
                              {c["sentByEmail"] || "automated"}
                            </p>
                          </td>
                          <td className="py-2.5 pr-4 tabular-nums font-medium text-[#171717]">
                            {c["sentCount"] ?? c["targetCount"] ?? 0}
                          </td>
                          <td className="py-2.5 pr-4 text-[11px] text-[#717680] whitespace-nowrap">
                            {formatDateTimeIst(c["createdAt"])}
                          </td>
                          <td className="py-2.5 text-right">
                            <StatusPill value={c["status"] || "Delivered"} />
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </PanelCard>
          </TabsContent>

          {/* TAB 3: WHATSAPP CLOUD API & TRANSACTIONAL SMS GATEWAYS */}
          <TabsContent value="gateways" className="space-y-5">
            {/* Master Automation Controls */}
            <PanelCard
              title="Omni-Channel Auto-Triggers"
              actions={
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={bootstrapWaMutation.isPending}
                  onClick={() => bootstrapWaMutation.mutate()}
                  className="h-8 border-[#d5d7da] bg-white text-xs text-[#171717]"
                >
                  Sync Meta WABA Templates ({waTemplatesQuery.data?.recommended?.length ?? 0})
                </Button>
              }
            >
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                {[
                  {
                    key: "whatsappEnabled",
                    label: "WhatsApp Cloud API",
                    desc: omniSettingsQuery.data?.gateways.whatsapp.mode || "Production",
                    val: omniSettingsQuery.data?.omniChannel.whatsappEnabled ?? true,
                  },
                  {
                    key: "smsEnabled",
                    label: "Indian Rapid SMS",
                    desc: omniSettingsQuery.data?.gateways.sms.senderId || "QKPRES",
                    val: omniSettingsQuery.data?.omniChannel.smsEnabled ?? true,
                  },
                  {
                    key: "clothesInspectedWhatsapp",
                    label: "Garment Inspection Cards",
                    desc: "Auto WhatsApp on hub check-in",
                    val: omniSettingsQuery.data?.omniChannel.clothesInspectedWhatsapp ?? true,
                  },
                  {
                    key: "deliveryOtpSms",
                    label: "Delivery OTP SMS",
                    desc: "High-priority OTP dispatch",
                    val: omniSettingsQuery.data?.omniChannel.deliveryOtpSms ?? true,
                  },
                ].map((item) => (
                  <div
                    key={item.key}
                    className="flex items-center justify-between rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3"
                  >
                    <div>
                      <p className="font-semibold text-[#171717]">{item.label}</p>
                      <p className="text-[11px] text-[#717680]">{item.desc}</p>
                    </div>
                    <Switch
                      checked={item.val}
                      onCheckedChange={(checked) =>
                        updateOmniMutation.mutate({ [item.key]: checked } as any)
                      }
                    />
                  </div>
                ))}
              </div>
            </PanelCard>

            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
              {/* WhatsApp Dispatch */}
              <PanelCard
                title={`WhatsApp Cloud API (${omniStatsQuery.data?.whatsapp.total ?? 0} sent)`}
                className="xl:col-span-6"
                actions={
                  <div className="inline-flex rounded-lg border border-[#e5e5e5] bg-[#f5f5f5] p-0.5 text-[11px] font-medium">
                    <button
                      type="button"
                      onClick={() => setWaMode("single")}
                      className={`rounded-md px-2.5 py-0.5 cursor-pointer ${
                        waMode === "single" ? "bg-white text-[#171717]" : "text-[#717680]"
                      }`}
                    >
                      Direct
                    </button>
                    <button
                      type="button"
                      onClick={() => setWaMode("bulk")}
                      className={`rounded-md px-2.5 py-0.5 cursor-pointer ${
                        waMode === "bulk" ? "bg-white text-[#171717]" : "text-[#717680]"
                      }`}
                    >
                      Bulk Cohort
                    </button>
                  </div>
                }
              >
                {waMode === "single" ? (
                  <div className="space-y-3 text-xs">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <Label className="text-xs font-medium">Recipient Phone *</Label>
                        <Input
                          value={waSingle.toPhone}
                          onChange={(e) =>
                            setWaSingle((prev) => ({ ...prev, toPhone: e.target.value }))
                          }
                          placeholder="e.g. 9258730561"
                          className="mt-1 h-8 border-[#d5d7da] bg-white text-xs"
                        />
                      </div>
                      <div>
                        <Label className="text-xs font-medium">Recipient Name</Label>
                        <Input
                          value={waSingle.recipientName}
                          onChange={(e) =>
                            setWaSingle((prev) => ({ ...prev, recipientName: e.target.value }))
                          }
                          className="mt-1 h-8 border-[#d5d7da] bg-white text-xs"
                        />
                      </div>
                    </div>
                    <Textarea
                      rows={3}
                      value={waSingle.messageBody}
                      onChange={(e) =>
                        setWaSingle((prev) => ({ ...prev, messageBody: e.target.value }))
                      }
                      className="border-[#d5d7da] bg-white text-xs"
                    />
                    <Button
                      type="button"
                      size="sm"
                      disabled={sendWaSingleMutation.isPending || !waSingle.toPhone.trim()}
                      onClick={() => sendWaSingleMutation.mutate(waSingle)}
                      className="h-8 bg-[#286cf0] hover:bg-[#1f5ad1] text-white text-xs"
                    >
                      Send WhatsApp Message
                    </Button>
                  </div>
                ) : (
                  <div className="space-y-3 text-xs">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <Select
                        value={waBulk.audience}
                        onValueChange={(v) => setWaBulk((prev) => ({ ...prev, audience: v }))}
                      >
                        <SelectTrigger className="h-8 border-[#d5d7da] bg-white text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">All (Cust + Partner + Rider)</SelectItem>
                          <SelectItem value="customers">All Customers</SelectItem>
                          <SelectItem value="partners">All Partners</SelectItem>
                          <SelectItem value="riders">All Captains / Riders</SelectItem>
                        </SelectContent>
                      </Select>
                      <Select
                        value={waBulk.city}
                        onValueChange={(v) => setWaBulk((prev) => ({ ...prev, city: v }))}
                      >
                        <SelectTrigger className="h-8 border-[#d5d7da] bg-white text-xs">
                          <SelectValue placeholder="City" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">All Cities</SelectItem>
                          {cities.map((c) => (
                            <SelectItem key={c} value={c}>
                              {c}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Select
                        value={waBulk.segment}
                        onValueChange={(v) => setWaBulk((prev) => ({ ...prev, segment: v }))}
                      >
                        <SelectTrigger className="h-8 border-[#d5d7da] bg-white text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">All Cohorts</SelectItem>
                          <SelectItem value="first_time">First-Time Customers</SelectItem>
                          <SelectItem value="repeat_customers">Repeat Customers</SelectItem>
                          <SelectItem value="vip">VIP Customers</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <Textarea
                      rows={3}
                      value={waBulk.messageBody}
                      onChange={(e) =>
                        setWaBulk((prev) => ({ ...prev, messageBody: e.target.value }))
                      }
                      className="border-[#d5d7da] bg-white text-xs"
                    />
                    <Button
                      type="button"
                      size="sm"
                      disabled={sendWaBulkMutation.isPending}
                      onClick={() =>
                        sendWaBulkMutation.mutate({
                          audience: waBulk.audience,
                          city: waBulk.city,
                          segment: waBulk.segment,
                          templateName: waBulk.templateName,
                          title: waBulk.title,
                          messageBody: waBulk.messageBody,
                          ...(waBulk.couponCode.trim()
                            ? { couponCode: waBulk.couponCode.trim() }
                            : {}),
                          ...(waBulk.customPhones.trim()
                            ? {
                                phones: waBulk.customPhones
                                  .split(/[,\n\s]+/)
                                  .filter(Boolean),
                              }
                            : {}),
                        })
                      }
                      className="h-8 bg-[#286cf0] hover:bg-[#1f5ad1] text-white text-xs"
                    >
                      Launch WhatsApp Broadcast
                    </Button>
                  </div>
                )}

                <div className="mt-4 pt-3 border-t border-[#e5e5e5] space-y-2">
                  <Input
                    value={waSearch}
                    onChange={(e) => setWaSearch(e.target.value)}
                    placeholder="Filter recent WhatsApp logs..."
                    className="h-8 border-[#d5d7da] bg-white text-xs"
                  />
                  <div className="max-h-56 overflow-y-auto divide-y divide-[#e5e5e5]">
                    {(waLogsQuery.data ?? []).slice(0, 20).map((w) => (
                      <div key={w._id || w.messageId} className="py-2 flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <p className="font-medium text-[#171717] truncate">
                            {w.recipientName || w.toPhone} ({w.toPhone})
                          </p>
                          <p className="text-[11px] text-[#717680] truncate">{w.messageBody}</p>
                        </div>
                        <StatusPill value={w.status} />
                      </div>
                    ))}
                  </div>
                </div>
              </PanelCard>

              {/* SMS Gateway Panel */}
              <PanelCard
                title={`Transactional SMS (${omniStatsQuery.data?.sms.total ?? 0} sent)`}
                className="xl:col-span-6"
              >
                <div className="space-y-3 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <Label className="text-xs font-medium">Mobile Number *</Label>
                      <Input
                        value={smsForm.toPhone}
                        onChange={(e) =>
                          setSmsForm((prev) => ({ ...prev, toPhone: e.target.value }))
                        }
                        placeholder="10-digit number"
                        className="mt-1 h-8 border-[#d5d7da] bg-white text-xs"
                      />
                    </div>
                    <div>
                      <Label className="text-xs font-medium">Purpose</Label>
                      <Select
                        value={smsForm.purpose}
                        onValueChange={(v) => setSmsForm((prev) => ({ ...prev, purpose: v }))}
                      >
                        <SelectTrigger className="mt-1 h-8 border-[#d5d7da] bg-white text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="operational_alert">Operational Alert</SelectItem>
                          <SelectItem value="delivery_otp">Delivery Verification Notice</SelectItem>
                          <SelectItem value="partner_notice">Partner Urgent Notice</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  <Textarea
                    rows={3}
                    value={smsForm.message}
                    onChange={(e) =>
                      setSmsForm((prev) => ({ ...prev, message: e.target.value }))
                    }
                    className="border-[#d5d7da] bg-white text-xs"
                  />
                  <Button
                    type="button"
                    size="sm"
                    disabled={sendSmsMutation.isPending || !smsForm.toPhone.trim()}
                    onClick={() => sendSmsMutation.mutate(smsForm)}
                    className="h-8 bg-[#286cf0] hover:bg-[#1f5ad1] text-white text-xs"
                  >
                    Transmit SMS
                  </Button>
                </div>

                <div className="mt-4 pt-3 border-t border-[#e5e5e5] space-y-2">
                  <Input
                    value={smsSearch}
                    onChange={(e) => setSmsSearch(e.target.value)}
                    placeholder="Filter SMS logs..."
                    className="h-8 border-[#d5d7da] bg-white text-xs"
                  />
                  <div className="max-h-56 overflow-y-auto divide-y divide-[#e5e5e5]">
                    {(smsLogsQuery.data ?? []).slice(0, 20).map((s) => (
                      <div key={s._id || s.messageId} className="py-2 flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <p className="font-medium text-[#171717] truncate">
                            {s.toPhone} · {s.provider}
                          </p>
                          <p className="text-[11px] text-[#717680] truncate">{s.message}</p>
                        </div>
                        <StatusPill value={s.status} />
                      </div>
                    ))}
                  </div>
                </div>
              </PanelCard>
            </div>
          </TabsContent>

          {/* TAB 4: ADMIN ACTIVITY AUDIT LOG */}
          <TabsContent value="activity_log" className="space-y-4">
            <PanelCard
              title={`Admin Notification & Gateway Activity Log (${activityLogs.length})`}
              icon={<History className="size-4 text-[#286cf0]" />}
            >
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#e5e5e5] text-[11px] font-medium text-[#717680]">
                    <tr>
                      <th className="py-2.5 pr-4">Timestamp (IST)</th>
                      <th className="py-2.5 pr-4">Sent By Admin</th>
                      <th className="py-2.5 pr-4">Action &amp; Category</th>
                      <th className="py-2.5 pr-4">Target Audience &amp; Area</th>
                      <th className="py-2.5 pr-4">Title &amp; Message</th>
                      <th className="py-2.5 text-right">Delivered / Failed</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#e5e5e5]">
                    {activityLogs.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-8 text-center text-[#717680]">
                          No admin messaging activity recorded yet. Every new broadcast, WhatsApp, or SMS sent from this panel is logged here.
                        </td>
                      </tr>
                    ) : (
                      activityLogs.map((log) => (
                        <tr key={log.id} className="hover:bg-[#fafafa]">
                          <td className="py-2.5 pr-4 text-[11px] text-[#717680] whitespace-nowrap">
                            {formatDateTimeIst(log.createdAt)}
                          </td>
                          <td className="py-2.5 pr-4">
                            <p className="font-semibold text-[#171717]">{log.sentByName || "Admin"}</p>
                            <p className="text-[11px] text-[#717680]">
                              {log.sentByEmail || log.sentByRole || "admin"}
                            </p>
                          </td>
                          <td className="py-2.5 pr-4 text-[11px]">
                            <p className="font-medium text-[#171717] capitalize">
                              {log.actionType.replace(/_/g, " ")}
                            </p>
                            <span className="inline-block rounded border border-[#e5e5e5] bg-[#fafafa] px-1.5 py-0.5 text-[10px] font-medium text-[#171717]">
                              {log.category}
                            </span>
                          </td>
                          <td className="py-2.5 pr-4 text-[11px]">
                            <p className="font-medium text-[#171717]">{log.targetSummary}</p>
                            {(log.recipientSamples || []).length > 0 ? (
                              <p className="text-[#717680] truncate max-w-[220px]">
                                Samples: {log.recipientSamples.join(", ")}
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
                              <span className="ml-1.5 text-[#eb4137]">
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
        </Tabs>
      </div>
    </AdminShell>
  );
}

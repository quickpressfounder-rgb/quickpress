import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bell,
  CheckSquare,
  ChevronDown,
  Download,
  Eye,
  History,
  Mail,
  MessageSquare,
  RefreshCw,
  Search,
  Send,
  Settings2,
  Smartphone,
  Square,
} from "lucide-react";
import { toast } from "sonner";

import { AdminShell } from "../AdminShell";
import { StatusPill } from "../AdminUI";
import {
  PageHeaderBar,
  PanelCard,
  ScopedFilterBar,
  TappableKpiTile,
} from "../layout/PagePrimitives";
import { AnimatedCounter } from "../ui/AnimatedCounter";
import { Button } from "@/shared/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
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
import { Textarea } from "@/shared/ui/textarea";
import {
  fetchCommunicationDesk,
  sendRoleCommunication,
  type CommunicationChannelFilter,
} from "@/api/communications";
import { fetchEmailDetail } from "@/api/emails";
import { exportCsvData } from "@/lib/crm-pdf-export";
import {
  COMMUNICATION_KPI_LIST,
  getCommunicationRoleMeta,
  type CommunicationRoleKey,
} from "@/lib/communication-desks";
import { ThreadViewer } from "@/routes/-email-studio-campaigns";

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

export function CommunicationDeskWorkspace({
  role,
  initialMode = "message",
}: {
  role: CommunicationRoleKey;
  initialMode?: "message" | "email";
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const meta = getCommunicationRoleMeta(role);
  const composeInputRef = useRef<HTMLInputElement | null>(null);

  // Clean scoped filters
  const [timeframe, setTimeframe] = useState("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [city, setCity] = useState("all");
  const [pincode, setPincode] = useState("all");
  const [segment, setSegment] = useState("all");
  const [searchQ, setSearchQ] = useState("");
  const [trackerChannel, setTrackerChannel] = useState<CommunicationChannelFilter>("all");
  const [trackerStatus, setTrackerStatus] = useState("all");

  // Selection state ("pick 1+" OR "all filtered")
  const [targetMode, setTargetMode] = useState<"individual" | "bulk">("individual");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Compose box — STRICTLY EMPTY defaults (no hardcoded preset messages)
  const [composeTab, setComposeTab] = useState<"message" | "email">(initialMode);
  const [msgChannel, setMsgChannel] = useState<"push" | "whatsapp" | "sms">("push");
  const [emailType, setEmailType] = useState("Direct");
  const [titleOrSubject, setTitleOrSubject] = useState("");
  const [body, setBody] = useState("");
  const [showExtras, setShowExtras] = useState(false);
  const [couponCode, setCouponCode] = useState("");
  const [ctaUrl, setCtaUrl] = useState("");
  const [cc, setCc] = useState("");

  // Inspect Email dialog
  const [inspectEmailId, setInspectEmailId] = useState<string | null>(null);

  // Reset compose & selections cleanly whenever switching Customer / Partner / Rider menu
  useEffect(() => {
    setSegment("all");
    setCity("all");
    setPincode("all");
    setSearchQ("");
    setTrackerChannel("all");
    setTrackerStatus("all");
    setSelectedIds([]);
    setTargetMode("individual");
    setTitleOrSubject("");
    setBody("");
    setCouponCode("");
    setCtaUrl("");
    setCc("");
    setShowExtras(false);
  }, [role]);

  const deskQuery = useQuery({
    queryKey: [
      "admin",
      "comms-desk",
      role,
      timeframe,
      dateFrom,
      dateTo,
      city,
      pincode,
      segment,
      trackerChannel,
      trackerStatus,
      searchQ,
    ],
    queryFn: () =>
      fetchCommunicationDesk(role, {
        timeframe,
        dateFrom: timeframe === "custom" ? dateFrom : "",
        dateTo: timeframe === "custom" ? dateTo : "",
        city,
        pincode,
        segment,
        channel: trackerChannel,
        status: trackerStatus,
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
    mutationFn: (payload: Parameters<typeof sendRoleCommunication>[1]) =>
      sendRoleCommunication(role, payload),
    onSuccess: (res) => {
      toast.success(
        `Sent via ${res.channel.toUpperCase()} to ${res.sent} ${meta.recipientNoun.toLowerCase()}(s)${
          res.failed ? ` (${res.failed} failed)` : ""
        }.`
      );
      setTitleOrSubject("");
      setBody("");
      setCouponCode("");
      setCtaUrl("");
      setCc("");
      if (targetMode === "individual") {
        setSelectedIds([]);
      }
      queryClient.invalidateQueries({ queryKey: ["admin", "comms-desk", role] });
    },
    onError: (err: any) => {
      toast.error(err?.message || "Failed to dispatch message.");
    },
  });

  const data = deskQuery.data;
  const summary = data?.summary;
  const recipients = data?.recipients ?? [];
  const trackerItems = data?.trackerItems ?? [];
  const cities = data?.facets?.cities ?? [];
  const pincodes = data?.facets?.pincodes ?? [];

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const effectiveChannel: "push" | "whatsapp" | "sms" | "email" =
    composeTab === "email" ? "email" : msgChannel;

  const needsHeadline = effectiveChannel === "push" || effectiveChannel === "email";

  const targetCount =
    targetMode === "individual" ? selectedIds.length : recipients.length;

  const selectedRecipientsPreview = useMemo(() => {
    if (targetMode === "bulk") {
      return `All ${recipients.length} filtered ${meta.shortLabel}`;
    }
    if (selectedIds.length === 0) return `No ${meta.recipientNoun.toLowerCase()} picked yet`;
    const names = recipients
      .filter((r) => selectedSet.has(r.id))
      .slice(0, 2)
      .map((r) => r.name);
    if (selectedIds.length <= 2 && names.length > 0) return names.join(", ");
    return `${selectedIds.length} ${meta.shortLabel} selected`;
  }, [targetMode, recipients, selectedIds.length, selectedSet, meta]);

  const toggleRecipient = (id: string) => {
    setTargetMode("individual");
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return Array.from(next);
    });
  };

  const quickTargetSingle = (id: string, mode: "message" | "email") => {
    setTargetMode("individual");
    setSelectedIds([id]);
    setComposeTab(mode);
    setTimeout(() => composeInputRef.current?.focus(), 40);
  };

  const handleSend = () => {
    if (!body.trim()) {
      toast.error("Please type your message first.");
      return;
    }
    if (needsHeadline && !titleOrSubject.trim()) {
      toast.error(
        effectiveChannel === "email"
          ? "Please enter an email subject line."
          : "Please enter a notification title."
      );
      return;
    }
    if (targetMode === "individual" && selectedIds.length === 0) {
      toast.error(`Pick at least 1 ${meta.recipientNoun.toLowerCase()} or choose All Filtered.`);
      return;
    }

    sendMutation.mutate({
      channel: effectiveChannel,
      mode: targetMode,
      ...(targetMode === "individual" ? { recipientIds: selectedIds } : {}),
      city,
      pincode,
      segment,
      q: searchQ.trim(),
      messageType: composeTab === "email" ? emailType : "Direct",
      ...(effectiveChannel === "email"
        ? { subject: titleOrSubject.trim() }
        : { title: titleOrSubject.trim() }),
      body: body.trim(),
      ...(couponCode.trim() ? { couponCode: couponCode.trim().toUpperCase() } : {}),
      ...(ctaUrl.trim() ? { ctaUrl: ctaUrl.trim() } : {}),
      ...(cc.trim() ? { cc: cc.trim() } : {}),
    });
  };

  const kpiValues: Record<string, { value: number; subtext: string; tone?: "default" | "primary" | "danger" }> = {
    today_sent: {
      value: summary?.todaySent ?? 0,
      subtext: `${summary?.todayPush ?? 0} push · ${summary?.todayWaSms ?? 0} WA/SMS · ${summary?.todayEmails ?? 0} email`,
      tone: "primary",
    },
    push_messages: {
      value: summary?.pushSent ?? 0,
      subtext: "Push & In-App notifications",
    },
    wa_sms_messages: {
      value: summary?.waSmsSent ?? 0,
      subtext: "WhatsApp & SMS dispatched",
    },
    email_messages: {
      value: summary?.emailSent ?? 0,
      subtext: "Emails dispatched",
    },
    delivery_health: {
      value: summary?.deliveryRate ?? 100,
      subtext: `${summary?.failedCount ?? 0} failed in scope`,
      tone: (summary?.failedCount ?? 0) > 0 ? "danger" : "default",
    },
    reachable_profiles: {
      value: summary?.reachableProfiles ?? 0,
      subtext: `${summary?.phoneReachable ?? 0} phone · ${summary?.emailReachable ?? 0} email`,
    },
  };

  const hasFilters =
    timeframe !== "all" ||
    city !== "all" ||
    pincode !== "all" ||
    segment !== "all" ||
    searchQ.trim() !== "" ||
    trackerChannel !== "all" ||
    trackerStatus !== "all";

  return (
    <AdminShell
      title={meta.label}
      subtitle={`Dedicated ${meta.shortLabel.toLowerCase()} recipient directory, manual messaging & email composer, and live sent tracker`}
    >
      <div className="space-y-5 pb-10">
        <PageHeaderBar
          eyebrow={`${meta.shortLabel.toUpperCase()} COMMUNICATIONS`}
          title={meta.label}
          dateLabel={data?.todayIst ? `IST ${data.todayIst}` : ""}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => navigate({ to: "/notifications/settings" })}
                className="h-8 border-[#d5d7da] bg-white text-xs text-[#171717]"
              >
                <Settings2 className="size-3.5 mr-1.5" />
                Templates &amp; Gateways
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={trackerItems.length === 0}
                onClick={() =>
                  exportCsvData(
                    `${role}_communication_tracker`,
                    trackerItems.map((t) => ({
                      timestamp: t.createdAt,
                      channel: t.channel,
                      type: t.category,
                      target: t.targetSummary,
                      title: t.title,
                      message: t.messagePreview,
                      delivered: t.deliveredCount,
                      failed: t.failedCount,
                      sentBy: t.sentByName,
                      status: t.status,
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
                variant="outline"
                size="sm"
                onClick={() => deskQuery.refetch()}
                className="h-8 border-[#d5d7da] bg-white text-xs text-[#171717]"
              >
                <RefreshCw className={`size-3.5 ${deskQuery.isFetching ? "animate-spin" : ""}`} />
              </Button>
            </div>
          }
        />

        {/* Single-line Scoped Filters */}
        <ScopedFilterBar
          singleLine
          showReset={hasFilters}
          onReset={() => {
            setTimeframe("all");
            setDateFrom("");
            setDateTo("");
            setCity("all");
            setPincode("all");
            setSegment("all");
            setTrackerChannel("all");
            setTrackerStatus("all");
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
                className="h-8 w-[130px] border-[#d5d7da] bg-white text-xs"
              />
              <Input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="h-8 w-[130px] border-[#d5d7da] bg-white text-xs"
              />
            </>
          ) : null}

          <Select value={segment} onValueChange={setSegment}>
            <SelectTrigger className="h-8 w-[160px] border-[#d5d7da] bg-white text-xs text-[#171717]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {meta.segmentOptions.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={city} onValueChange={setCity}>
            <SelectTrigger className="h-8 w-[128px] border-[#d5d7da] bg-white text-xs text-[#171717]">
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

          <Select value={pincode} onValueChange={setPincode}>
            <SelectTrigger className="h-8 w-[124px] border-[#d5d7da] bg-white text-xs text-[#171717]">
              <SelectValue placeholder="Pincode" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All PINs</SelectItem>
              {pincodes.map((p) => (
                <SelectItem key={p} value={p}>
                  {p}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Input
            value={searchQ}
            onChange={(e) => setSearchQ(e.target.value)}
            placeholder={`Search ${meta.recipientNoun.toLowerCase()} name, phone, email...`}
            className="h-8 min-w-[180px] flex-1 border-[#d5d7da] bg-white text-xs"
          />
        </ScopedFilterBar>

        {/* 6 Tappable Role-Scoped KPIs */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3.5">
          {COMMUNICATION_KPI_LIST.map((k) => {
            const Icon = k.icon;
            const info = kpiValues[k.key] || { value: 0, subtext: "" };
            return (
              <TappableKpiTile
                key={k.key}
                label={k.label}
                value={
                  <AnimatedCounter
                    value={info.value}
                    format={k.isCount ? "number" : "percent"}
                  />
                }
                subtext={info.subtext}
                icon={<Icon className="size-4" />}
                {...(info.tone ? { tone: info.tone } : {})}
                onClick={() =>
                  navigate({
                    to: "/notifications/$role/kpi/$kpiKey",
                    params: { role, kpiKey: k.key },
                  })
                }
              />
            );
          })}
        </div>

        {/* Simple 2-Column Workspace: Left = Role Recipients List, Right = Clean Manual Compose */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* 1. PICK RECIPIENTS (STRICTLY THIS ROLE ONLY) */}
          <PanelCard
            title={`1. ${meta.shortLabel} List (${recipients.length})`}
            icon={<meta.icon className="size-4 text-[#286cf0]" />}
            className="xl:col-span-6"
            actions={
              <div className="inline-flex rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-0.5 text-[11px] font-medium">
                <button
                  type="button"
                  onClick={() => setTargetMode("individual")}
                  className={`rounded-md px-2 py-1 cursor-pointer transition-colors ${
                    targetMode === "individual"
                      ? "bg-[#286cf0] text-white"
                      : "text-[#717680] hover:text-[#171717]"
                  }`}
                >
                  Pick Selected ({selectedIds.length})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTargetMode("bulk");
                    setSelectedIds([]);
                  }}
                  className={`rounded-md px-2 py-1 cursor-pointer transition-colors ${
                    targetMode === "bulk"
                      ? "bg-[#286cf0] text-white"
                      : "text-[#717680] hover:text-[#171717]"
                  }`}
                >
                  All Filtered ({recipients.length})
                </button>
              </div>
            }
          >
            <div className="space-y-3">
              {/* Quick list toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="relative flex-1 min-w-[180px]">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-[#717680]" />
                  <Input
                    value={searchQ}
                    onChange={(e) => setSearchQ(e.target.value)}
                    placeholder={`Filter ${meta.shortLabel.toLowerCase()} by name, phone, email...`}
                    className="h-8 pl-8 border-[#d5d7da] bg-white text-xs"
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={recipients.length === 0}
                    onClick={() => {
                      setTargetMode("individual");
                      setSelectedIds(recipients.map((r) => r.id));
                    }}
                    className="h-8 border-[#d5d7da] bg-white text-[11px] text-[#171717]"
                  >
                    Select All
                  </Button>
                  {selectedIds.length > 0 ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setSelectedIds([])}
                      className="h-8 border-[#d5d7da] bg-white text-[11px] text-[#eb4137]"
                    >
                      Clear
                    </Button>
                  ) : null}
                </div>
              </div>

              {/* Scrollable Clean Recipient Rows */}
              <div className="max-h-[430px] overflow-y-auto rounded-lg border border-[#e5e5e5] bg-white divide-y divide-[#e5e5e5]">
                {recipients.length === 0 ? (
                  <div className="py-12 text-center text-xs text-[#717680]">
                    No matching {meta.shortLabel.toLowerCase()} found. Adjust City, Pincode, or Segment filter.
                  </div>
                ) : (
                  recipients.map((rec) => {
                    const isChecked = targetMode === "bulk" || selectedSet.has(rec.id);
                    const subTag =
                      role === "customer"
                        ? rec.customerType === "first_time"
                          ? "First-Time"
                          : rec.customerType === "repeat_customers"
                          ? `Repeat (${rec.orderCount || 0})`
                          : "0 Orders"
                        : role === "partner"
                        ? rec.fleetMode === "own_fleet"
                          ? "Own Fleet"
                          : "QP Fleet"
                        : rec.fleetType === "own_fleet"
                        ? "Own Fleet"
                        : "Captain";

                    return (
                      <div
                        key={rec.id}
                        className={`px-3 py-2.5 flex items-center justify-between gap-2 text-xs transition-colors ${
                          targetMode === "individual" && selectedSet.has(rec.id)
                            ? "bg-[#286cf0]/5"
                            : "hover:bg-[#fafafa]"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => toggleRecipient(rec.id)}
                          className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                        >
                          {isChecked ? (
                            <CheckSquare className="size-4 text-[#286cf0] shrink-0" />
                          ) : (
                            <Square className="size-4 text-[#a4a7ae] shrink-0" />
                          )}
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="font-semibold text-[#171717] truncate">
                                {rec.name}
                              </span>
                              <span className="rounded border border-[#e5e5e5] bg-[#fafafa] px-1.5 py-0.5 text-[10px] font-medium text-[#717680] shrink-0">
                                {subTag}
                              </span>
                            </div>
                            <p className="text-[11px] text-[#717680] truncate">
                              {rec.phone || "No phone"}
                              {rec.email ? ` · ${rec.email}` : " · No email"}
                              {rec.city ? ` · ${rec.city}` : ""}
                              {rec.pincode ? ` (${rec.pincode})` : ""}
                            </p>
                          </div>
                        </button>

                        {/* 1-click quick message / email actions per person/store/rider */}
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => quickTargetSingle(rec.id, "message")}
                            className="rounded border border-[#d5d7da] bg-white px-2 py-1 text-[11px] font-medium text-[#171717] hover:border-[#286cf0] hover:text-[#286cf0] cursor-pointer"
                            title={`Send Message to ${rec.name}`}
                          >
                            Msg
                          </button>
                          <button
                            type="button"
                            disabled={!rec.email}
                            onClick={() => quickTargetSingle(rec.id, "email")}
                            className="rounded border border-[#d5d7da] bg-white px-2 py-1 text-[11px] font-medium text-[#171717] hover:border-[#286cf0] hover:text-[#286cf0] disabled:opacity-40 cursor-pointer"
                            title={rec.email ? `Send Email to ${rec.email}` : "No email on record"}
                          >
                            Email
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </PanelCard>

          {/* 2. TYPE & SEND MANUALLY (ZERO HARDCODED PRESETS / TEXT) */}
          <PanelCard
            title={`2. Write & Send to ${meta.shortLabel}`}
            icon={<Send className="size-4 text-[#286cf0]" />}
            className="xl:col-span-6"
            actions={
              <span className="rounded-md border border-[#286cf0]/25 bg-[#286cf0]/10 px-2 py-0.5 text-[11px] font-semibold text-[#286cf0]">
                To: {selectedRecipientsPreview}
              </span>
            }
          >
            <div className="space-y-4">
              {/* Simple 2-way Compose Switch: Message vs Email */}
              <div className="grid grid-cols-2 gap-1.5 rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-1">
                <button
                  type="button"
                  onClick={() => setComposeTab("message")}
                  className={`flex items-center justify-center gap-1.5 rounded-md py-2 text-xs font-semibold cursor-pointer transition-colors ${
                    composeTab === "message"
                      ? "bg-[#286cf0] text-white"
                      : "text-[#717680] hover:text-[#171717]"
                  }`}
                >
                  <MessageSquare className="size-3.5" />
                  Send Message
                </button>
                <button
                  type="button"
                  onClick={() => setComposeTab("email")}
                  className={`flex items-center justify-center gap-1.5 rounded-md py-2 text-xs font-semibold cursor-pointer transition-colors ${
                    composeTab === "email"
                      ? "bg-[#286cf0] text-white"
                      : "text-[#717680] hover:text-[#171717]"
                  }`}
                >
                  <Mail className="size-3.5" />
                  Send Email
                </button>
              </div>

              {/* Channel or Email Type Selector */}
              {composeTab === "message" ? (
                <div>
                  <Label className="text-[11px] font-medium text-[#717680] block mb-1.5">
                    Delivery Channel
                  </Label>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { id: "push", label: "App & Push", icon: Bell },
                      { id: "whatsapp", label: "WhatsApp", icon: MessageSquare },
                      { id: "sms", label: "SMS", icon: Smartphone },
                    ].map((opt) => {
                      const Icon = opt.icon;
                      const active = msgChannel === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setMsgChannel(opt.id as any)}
                          className={`flex items-center justify-center gap-1.5 rounded-lg border py-2 text-xs font-medium cursor-pointer transition-colors ${
                            active
                              ? "border-[#286cf0] bg-[#286cf0]/10 text-[#286cf0]"
                              : "border-[#e5e5e5] bg-white text-[#717680] hover:text-[#171717]"
                          }`}
                        >
                          <Icon className="size-3.5" />
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div>
                  <Label className="text-[11px] font-medium text-[#717680] block mb-1.5">
                    Email Purpose
                  </Label>
                  <div className="flex flex-wrap gap-1.5">
                    {["Direct", "Offer", "Notice", "Alert", "Agreement"].map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setEmailType(t)}
                        className={`rounded-md border px-2.5 py-1 text-xs font-medium cursor-pointer transition-colors ${
                          emailType === t
                            ? "border-[#286cf0] bg-[#286cf0]/10 text-[#286cf0]"
                            : "border-[#e5e5e5] bg-white text-[#717680] hover:text-[#171717]"
                        }`}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Title or Email Subject (Always starts empty) */}
              {effectiveChannel !== "sms" ? (
                <div>
                  <Label className="text-xs font-medium text-[#171717]">
                    {composeTab === "email"
                      ? "Email Subject *"
                      : effectiveChannel === "push"
                      ? "Notification Title *"
                      : "Header / Title (Optional)"}
                  </Label>
                  <Input
                    ref={composeInputRef}
                    value={titleOrSubject}
                    onChange={(e) => setTitleOrSubject(e.target.value)}
                    placeholder={
                      composeTab === "email"
                        ? "Type your email subject..."
                        : effectiveChannel === "push"
                        ? "Type notification headline..."
                        : "Optional short title..."
                    }
                    className="mt-1 h-9 border-[#d5d7da] bg-white text-xs"
                  />
                </div>
              ) : null}

              {/* Message Body (Always starts empty — type manually) */}
              <div>
                <Label className="text-xs font-medium text-[#171717]">Message *</Label>
                <Textarea
                  rows={6}
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  placeholder={`Type your ${composeTab === "email" ? "email" : "message"} for selected ${meta.shortLabel.toLowerCase()}...`}
                  className="mt-1 border-[#d5d7da] bg-white text-xs leading-relaxed"
                />
              </div>

              {/* Collapsible Optional Fields */}
              <div>
                <button
                  type="button"
                  onClick={() => setShowExtras((v) => !v)}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[#717680] hover:text-[#171717] cursor-pointer"
                >
                  <ChevronDown
                    className={`size-3.5 transition-transform ${showExtras ? "rotate-180" : ""}`}
                  />
                  Optional Promo Code, Action Link{composeTab === "email" ? " or CC" : ""}
                </button>

                {showExtras ? (
                  <div className="mt-2.5 grid grid-cols-1 sm:grid-cols-2 gap-2.5 rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3">
                    <div>
                      <Label className="text-[11px] text-[#717680]">Coupon Code (Optional)</Label>
                      <Input
                        value={couponCode}
                        onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                        placeholder="e.g. WASH20"
                        className="mt-1 h-8 border-[#d5d7da] bg-white font-mono text-xs uppercase"
                      />
                    </div>
                    <div>
                      <Label className="text-[11px] text-[#717680]">Action URL / Route</Label>
                      <Input
                        value={ctaUrl}
                        onChange={(e) => setCtaUrl(e.target.value)}
                        placeholder={composeTab === "email" ? "https://withquickpress.com" : "/offers"}
                        className="mt-1 h-8 border-[#d5d7da] bg-white font-mono text-xs"
                      />
                    </div>
                    {composeTab === "email" ? (
                      <div className="sm:col-span-2">
                        <Label className="text-[11px] text-[#717680]">CC Emails (Optional)</Label>
                        <Input
                          value={cc}
                          onChange={(e) => setCc(e.target.value)}
                          placeholder="ops@withquickpress.com"
                          className="mt-1 h-8 border-[#d5d7da] bg-white text-xs"
                        />
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>

              {/* Send Action Row */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5]">
                <span className="text-[11px] text-[#717680]">
                  Target: <strong className="text-[#171717]">{targetCount}</strong>{" "}
                  {meta.recipientNoun.toLowerCase()}(s)
                </span>
                <Button
                  type="button"
                  onClick={handleSend}
                  disabled={sendMutation.isPending}
                  className="h-9 bg-[#286cf0] hover:bg-[#1f5ad1] text-white text-xs font-semibold px-4"
                >
                  <Send className="size-3.5 mr-1.5" />
                  {sendMutation.isPending
                    ? "Sending..."
                    : composeTab === "email"
                    ? `Send Email (${targetCount})`
                    : `Send ${msgChannel === "push" ? "Push" : msgChannel.toUpperCase()} (${targetCount})`}
                </Button>
              </div>
            </div>
          </PanelCard>
        </div>

        {/* 3. ROLE-SCOPED SENT TRACKER & AUDIT */}
        <PanelCard
          title={`3. ${meta.recipientNoun} Sent Tracker (${trackerItems.length})`}
          icon={<History className="size-4 text-[#286cf0]" />}
          actions={
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="inline-flex rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-0.5 text-[11px] font-medium">
                {(
                  [
                    { id: "all", label: "All" },
                    { id: "push", label: "Push" },
                    { id: "whatsapp", label: "WhatsApp" },
                    { id: "sms", label: "SMS" },
                    { id: "email", label: "Email" },
                  ] as const
                ).map((ch) => (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => setTrackerChannel(ch.id)}
                    className={`rounded-md px-2 py-0.5 cursor-pointer transition-colors ${
                      trackerChannel === ch.id
                        ? "bg-white text-[#171717] shadow-2xs"
                        : "text-[#717680] hover:text-[#171717]"
                    }`}
                  >
                    {ch.label}
                  </button>
                ))}
              </div>

              <div className="inline-flex rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-0.5 text-[11px] font-medium">
                {[
                  { id: "all", label: "All Status" },
                  { id: "delivered", label: "Delivered" },
                  { id: "failed", label: "Failed" },
                ].map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setTrackerStatus(st.id)}
                    className={`rounded-md px-2 py-0.5 cursor-pointer transition-colors ${
                      trackerStatus === st.id
                        ? "bg-white text-[#171717] shadow-2xs"
                        : "text-[#717680] hover:text-[#171717]"
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
            </div>
          }
        >
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#e5e5e5] text-[11px] font-medium text-[#717680]">
                <tr>
                  <th className="py-2.5 pr-4">Time (IST)</th>
                  <th className="py-2.5 pr-4">Channel</th>
                  <th className="py-2.5 pr-4">Recipient / Area</th>
                  <th className="py-2.5 pr-4">Title / Message</th>
                  <th className="py-2.5 pr-4">Delivery</th>
                  <th className="py-2.5 pr-4">Sent By</th>
                  <th className="py-2.5 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e5e5e5]">
                {trackerItems.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-[#717680]">
                      No sent messages or emails recorded yet for {meta.shortLabel.toLowerCase()}.
                    </td>
                  </tr>
                ) : (
                  trackerItems.map((item) => (
                    <tr key={`${item.channel}-${item.id}`} className="hover:bg-[#fafafa]">
                      <td className="py-2.5 pr-4 text-[11px] text-[#717680] whitespace-nowrap">
                        {formatIst(item.createdAt)}
                      </td>
                      <td className="py-2.5 pr-4 whitespace-nowrap">
                        <span className="inline-block rounded border border-[#e5e5e5] bg-[#fafafa] px-2 py-0.5 text-[10px] font-semibold uppercase text-[#171717]">
                          {item.channel}
                        </span>
                      </td>
                      <td className="py-2.5 pr-4 max-w-[200px]">
                        <p className="font-medium text-[#171717] truncate">{item.targetSummary}</p>
                        {item.recipientSamples?.length > 0 ? (
                          <p className="text-[11px] text-[#717680] truncate">
                            {item.recipientSamples.join(", ")}
                          </p>
                        ) : null}
                      </td>
                      <td className="py-2.5 pr-4 max-w-xs">
                        <p className="font-semibold text-[#171717] truncate">{item.title}</p>
                        <p className="text-[11px] text-[#717680] truncate">{item.messagePreview}</p>
                      </td>
                      <td className="py-2.5 pr-4 text-[11px] tabular-nums whitespace-nowrap">
                        <span className="font-semibold text-[#048a4c]">
                          {item.deliveredCount} ok
                        </span>
                        {item.failedCount > 0 ? (
                          <span className="ml-1 text-[#eb4137]">/ {item.failedCount} fail</span>
                        ) : null}
                        {item.channel === "email" && item.openCount > 0 ? (
                          <span className="block text-[10px] text-[#717680]">
                            {item.openCount} opens
                          </span>
                        ) : null}
                      </td>
                      <td className="py-2.5 pr-4 text-[11px]">
                        <p className="font-medium text-[#171717]">{item.sentByName || "Admin"}</p>
                        <p className="text-[#717680] truncate max-w-[130px]">
                          {item.sentByEmail}
                        </p>
                      </td>
                      <td className="py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <StatusPill value={item.status} />
                          {item.channel === "email" && item.emailId ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => setInspectEmailId(item.emailId || null)}
                              className="h-7 border-[#d5d7da] bg-white px-2 text-[11px]"
                              title="Inspect Email"
                            >
                              <Eye className="size-3" />
                            </Button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </PanelCard>
      </div>

      {/* Inspect Email Dialog */}
      {inspectEmailId ? (
        <Dialog open={Boolean(inspectEmailId)} onOpenChange={() => setInspectEmailId(null)}>
          <DialogContent className="max-w-3xl max-h-[86vh] overflow-y-auto bg-white border-[#e5e5e5]">
            <DialogHeader>
              <DialogTitle className="text-sm font-bold text-[#171717]">
                {detailQuery.data?.subject || "Sent Email Preview"}
              </DialogTitle>
              <DialogDescription className="text-xs text-[#717680]">
                To: {detailQuery.data?.recipient || "..."} · Sent By:{" "}
                {detailQuery.data?.sentByName || "Admin"}
              </DialogDescription>
            </DialogHeader>
            {detailQuery.data ? (
              <div className="space-y-4">
                <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-2">
                  <iframe
                    srcDoc={detailQuery.data.htmlBody || detailQuery.data.plainText || ""}
                    title="Email Content"
                    className="w-full h-[340px] rounded bg-white border border-[#e5e5e5]"
                    sandbox="allow-same-origin"
                  />
                </div>
                <ThreadViewer
                  emailId={detailQuery.data.id}
                  onReply={() => setInspectEmailId(null)}
                />
              </div>
            ) : (
              <div className="py-10 text-center text-xs text-[#717680]">Loading email...</div>
            )}
          </DialogContent>
        </Dialog>
      ) : null}
    </AdminShell>
  );
}


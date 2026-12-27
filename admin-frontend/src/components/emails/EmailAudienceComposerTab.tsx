import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  BellRing,
  FileCheck2,
  Mail,
  Megaphone,
  Send,
  ShieldAlert,
  Tag,
} from "lucide-react";
import { toast } from "sonner";

import { PanelCard } from "../layout/PagePrimitives";
import {
  DEFAULT_TARGETING_STATE,
  RecipientTargetSelector,
  type TargetingState,
} from "../messaging/RecipientTargetSelector";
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
import { Textarea } from "@/shared/ui/textarea";
import { bulkSendEmails, createCampaign } from "@/api/emails";

const EMAIL_PRESETS = [
  {
    key: "offer_first_time",
    label: "First-Time Customer Offer",
    audience: "customer" as const,
    customerType: "first_time",
    emailType: "offer",
    category: "manual",
    subject: "Flat 30% Off on Your Next QuickPress Laundry Pickup",
    message:
      "Thank you for completing your first order with QuickPress. Book your second doorstep pickup within 48 hours and save 30% automatically.",
    couponCode: "SECOND30",
    ctaText: "Book Next Pickup",
    ctaUrl: "https://withquickpress.com",
  },
  {
    key: "offer_repeat",
    label: "Repeat Patron Offer",
    audience: "customer" as const,
    customerType: "repeat_customers",
    emailType: "promotion",
    category: "manual",
    subject: "Member Reward: Free Express Pickup & Priority Garment Care",
    message:
      "Thank you for being a repeat QuickPress customer. Enjoy complimentary 15-minute express doorstep pickup on all orders above ₹249 this week.",
    couponCode: "VIPFREE",
    ctaText: "Schedule Pickup",
    ctaUrl: "https://withquickpress.com",
  },
  {
    key: "partner_notice",
    label: "Partner SLA Official Notice",
    audience: "partner" as const,
    customerType: "all",
    emailType: "notice",
    category: "alert",
    subject: "Official Notice: 24-Hour Turnaround & Garment Inspection Compliance",
    message:
      "All QuickPress partner laundromats must log piece-level garment inspection photos before dispatching orders to delivery captains. Settlements follow verified digital delivery handover.",
    couponCode: "",
    ctaText: "Open Partner Console",
    ctaUrl: "https://partner.withquickpress.com",
  },
  {
    key: "rider_alert",
    label: "Captain Fleet Operational Alert",
    audience: "rider" as const,
    customerType: "all",
    emailType: "alert",
    category: "alert",
    subject: "Fleet Priority Alert: Peak Demand Bonus & COD Reconciliation",
    message:
      "Peak evening pickup volume is active across priority zones. Complete assigned pickups promptly and deposit collected COD float at the end of shift.",
    couponCode: "",
    ctaText: "Open Captain App",
    ctaUrl: "https://rider.withquickpress.com",
  },
  {
    key: "all_agreement",
    label: "All-Network Agreement Addendum",
    audience: "all" as const,
    customerType: "all",
    emailType: "agreement",
    category: "onboarding",
    subject: "Updated QuickPress Service Standards & Policy Acknowledgment",
    message:
      "Please review our updated quality assurance, turnaround commitment, and transparent payout policy issued by QuickPress Technologies Private Limited.",
    couponCode: "",
    ctaText: "Review Terms",
    ctaUrl: "https://withquickpress.com/terms",
  },
];

export function EmailAudienceComposerTab({
  initialTargeting,
  initialPrefill,
  onDispatched,
}: {
  initialTargeting?: TargetingState;
  initialPrefill?: {
    emailType?: string;
    subject?: string;
    message?: string;
    explicitEmails?: string[];
  } | null;
  onDispatched?: () => void;
}) {
  const queryClient = useQueryClient();

  const [targeting, setTargeting] = useState<TargetingState>(
    initialTargeting || DEFAULT_TARGETING_STATE
  );
  const [targetSummary, setTargetSummary] = useState({
    totalMatched: 0,
    effectiveCount: 0,
  });

  const [emailType, setEmailType] = useState(initialPrefill?.emailType || "offer");
  const [category, setCategory] = useState("manual");
  const [subject, setSubject] = useState(initialPrefill?.subject || "");
  const [message, setMessage] = useState(initialPrefill?.message || "");
  const [couponCode, setCouponCode] = useState("");
  const [ctaText, setCtaText] = useState("");
  const [ctaUrl, setCtaUrl] = useState("");
  const [cc, setCc] = useState("");
  const [extraEmails, setExtraEmails] = useState(
    (initialPrefill?.explicitEmails || []).join(", ")
  );

  const bulkMutation = useMutation({
    mutationFn: bulkSendEmails,
    onSuccess: (res) => {
      toast.success(
        `Dispatched ${res.sent}/${res.total} emails${res.failed ? ` (${res.failed} failed)` : ""} by ${res.sentByName || "Admin"}.`
      );
      setSubject("");
      setMessage("");
      setCouponCode("");
      queryClient.invalidateQueries({ queryKey: ["admin", "emails"] });
      onDispatched?.();
    },
    onError: (err: any) => toast.error(err?.message || "Email bulk dispatch failed."),
  });

  const campaignMutation = useMutation({
    mutationFn: createCampaign,
    onSuccess: (res) => {
      toast.success(res.message || `Campaign queued for ${res.totalRecipients} recipient(s).`);
      queryClient.invalidateQueries({ queryKey: ["admin", "emails"] });
      onDispatched?.();
    },
    onError: (err: any) => toast.error(err?.message || "Failed to queue campaign."),
  });

  const applyPreset = (p: (typeof EMAIL_PRESETS)[number]) => {
    setTargeting({
      ...DEFAULT_TARGETING_STATE,
      audience: p.audience,
      customerType: p.customerType,
    });
    setEmailType(p.emailType);
    setCategory(p.category);
    setSubject(p.subject);
    setMessage(p.message);
    setCouponCode(p.couponCode);
    setCtaText(p.ctaText);
    setCtaUrl(p.ctaUrl);
    toast.success(`Loaded preset: ${p.label}`);
  };

  const buildPayload = () => {
    const audiences =
      targeting.audience === "all"
        ? ["customer", "partner", "rider"]
        : [targeting.audience];
    const parsedExplicit = extraEmails
      .split(/[,\n;\s]+/)
      .map((s) => s.trim().toLowerCase())
      .filter((s) => s.includes("@"));

    return {
      audience:
        targeting.audience === "all" ? "all" : targeting.audience,
      audiences,
      ...(targeting.mode === "individual" && targeting.selectedIds.length > 0
        ? { recipientIds: targeting.selectedIds }
        : {}),
      ...(parsedExplicit.length > 0 ? { explicitEmails: parsedExplicit } : {}),
      city: targeting.city,
      pincode: targeting.pincode,
      area: targeting.area.trim() || "all",
      customerType: targeting.customerType,
      partnerType: targeting.partnerType,
      riderType: targeting.riderType,
      emailType,
      category,
      subject: subject.trim(),
      message: message.trim(),
      ...(couponCode.trim() ? { couponCode: couponCode.trim().toUpperCase() } : {}),
      ...(ctaText.trim() ? { ctaText: ctaText.trim() } : {}),
      ...(ctaUrl.trim() ? { ctaUrl: ctaUrl.trim() } : {}),
      ...(cc.trim() ? { cc: cc.trim() } : {}),
    };
  };

  const validateReady = () => {
    if (!subject.trim() || !message.trim()) {
      toast.error("Please enter both Email Subject Line and Message Body.");
      return false;
    }
    const hasExplicit = extraEmails
      .split(/[,\n;\s]+/)
      .some((s) => s.includes("@"));
    if (
      targeting.mode === "individual" &&
      targeting.selectedIds.length === 0 &&
      !hasExplicit
    ) {
      toast.error("Pick at least 1 recipient from the search list or enter an email address.");
      return false;
    }
    return true;
  };

  const handleDirectSend = () => {
    if (!validateReady()) return;
    bulkMutation.mutate(buildPayload());
  };

  const handleQueueCampaign = () => {
    if (!validateReady()) return;
    const p = buildPayload();
    campaignMutation.mutate({
      title: `${emailType.toUpperCase()}: ${p.subject.slice(0, 60)}`,
      audience:
        targeting.audience === "all"
          ? "all"
          : targeting.audience === "customer"
          ? targeting.customerType !== "all"
            ? targeting.customerType
            : "all_customers"
          : targeting.audience === "partner"
          ? "all_partners"
          : "all_riders",
      audiences: p.audiences,
      ...(p.recipientIds ? { recipientIds: p.recipientIds } : {}),
      emailType: p.emailType,
      customerType: p.customerType,
      partnerType: p.partnerType,
      riderType: p.riderType,
      subject: p.subject,
      message: p.message,
      ...(p.couponCode ? { couponCode: p.couponCode } : {}),
      ...(p.ctaText ? { ctaText: p.ctaText } : {}),
      ...(p.ctaUrl ? { ctaUrl: p.ctaUrl } : {}),
      ...(p.city && p.city !== "all" ? { city: p.city } : {}),
      ...(p.pincode && p.pincode !== "all" ? { pincode: p.pincode } : {}),
      ...(p.area && p.area !== "all" ? { area: p.area } : {}),
    });
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
      <div className="xl:col-span-7 space-y-5">
        <PanelCard
          title="Multi-Role Email Dispatcher (Single, Area Bulk & Cohort)"
          icon={<Mail className="size-4 text-[#286cf0]" />}
          actions={
            <span className="rounded-md border border-[#286cf0]/25 bg-[#286cf0]/10 px-2 py-0.5 text-[11px] font-semibold text-[#286cf0]">
              Verified Email Targets: {targetSummary.effectiveCount}
            </span>
          }
        >
          <div className="space-y-4">
            {/* Presets Strip */}
            <div>
              <Label className="text-[11px] font-semibold uppercase tracking-wider text-[#717680] block mb-1.5">
                Quick Business Presets
              </Label>
              <div className="flex flex-wrap gap-1.5">
                {EMAIL_PRESETS.map((p) => (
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

            {/* Unified Target Picker */}
            <RecipientTargetSelector
              channelMode="email"
              value={targeting}
              onChange={setTargeting}
              onResolvedSummary={(s) =>
                setTargetSummary({
                  totalMatched: s.totalMatched,
                  effectiveCount: s.effectiveCount,
                })
              }
            />

            {/* Type, Category & CC */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <Label className="text-xs font-medium text-[#171717]">Communication Type</Label>
                <Select value={emailType} onValueChange={setEmailType}>
                  <SelectTrigger className="mt-1 h-9 border-[#d5d7da] bg-white text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="offer">Offer / Voucher</SelectItem>
                    <SelectItem value="promotion">Promotional Campaign</SelectItem>
                    <SelectItem value="announcement">Official Announcement</SelectItem>
                    <SelectItem value="notice">Official Notice</SelectItem>
                    <SelectItem value="alert">Operational Alert</SelectItem>
                    <SelectItem value="agreement">Agreement / Policy</SelectItem>
                    <SelectItem value="manual">Direct Message</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div>
                <Label className="text-xs font-medium text-[#171717]">Log Category</Label>
                <Select value={category} onValueChange={setCategory}>
                  <SelectTrigger className="mt-1 h-9 border-[#d5d7da] bg-white text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="manual">Manual / Outreach</SelectItem>
                    <SelectItem value="onboarding">Agreement / Compliance</SelectItem>
                    <SelectItem value="alert">Alert / SLA Notice</SelectItem>
                    <SelectItem value="finance">Finance / Payout Notice</SelectItem>
                    <SelectItem value="order">Order Operations</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div>
                <Label className="text-xs font-medium text-[#171717]">CC Emails (Optional)</Label>
                <Input
                  value={cc}
                  onChange={(e) => setCc(e.target.value)}
                  placeholder="ops@withquickpress.com"
                  className="mt-1 h-9 border-[#d5d7da] bg-white text-xs"
                />
              </div>
            </div>

            {/* Extra Direct Email Addresses */}
            <div>
              <Label className="text-xs font-medium text-[#171717]">
                Additional Explicit Email(s) (Comma separated, optional)
              </Label>
              <Input
                value={extraEmails}
                onChange={(e) => setExtraEmails(e.target.value)}
                placeholder="e.g. partner1@gmail.com, captain@gmail.com"
                className="mt-1 h-9 border-[#d5d7da] bg-white text-xs"
              />
            </div>

            {/* Subject & Promo */}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-8">
                <Label className="text-xs font-medium text-[#171717]">Email Subject Line *</Label>
                <Input
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Clear, factual subject visible in inbox..."
                  className="mt-1 h-9 border-[#d5d7da] bg-white text-xs"
                />
              </div>
              <div className="sm:col-span-4">
                <Label className="text-xs font-medium text-[#171717]">Voucher / Ref Code</Label>
                <Input
                  value={couponCode}
                  onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                  placeholder="e.g. SAVE25"
                  className="mt-1 h-9 border-[#d5d7da] bg-white font-mono text-xs uppercase"
                />
              </div>
            </div>

            {/* Optional CTA Button */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <Label className="text-xs font-medium text-[#171717]">Action Button Label</Label>
                <Input
                  value={ctaText}
                  onChange={(e) => setCtaText(e.target.value)}
                  placeholder="e.g. Open QuickPress"
                  className="mt-1 h-9 border-[#d5d7da] bg-white text-xs"
                />
              </div>
              <div>
                <Label className="text-xs font-medium text-[#171717]">Action Button URL</Label>
                <Input
                  value={ctaUrl}
                  onChange={(e) => setCtaUrl(e.target.value)}
                  placeholder="https://withquickpress.com"
                  className="mt-1 h-9 border-[#d5d7da] bg-white font-mono text-xs"
                />
              </div>
            </div>

            {/* Body */}
            <div>
              <Label className="text-xs font-medium text-[#171717]">Email Body *</Label>
              <Textarea
                rows={5}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Write announcement, offer details, official notice, or SLA instructions..."
                className="mt-1 border-[#d5d7da] bg-white text-xs leading-relaxed"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#e5e5e5]">
              <p className="text-[11px] text-[#717680]">
                Every email sent is attributed to your signed-in Admin account in the Email Activity Audit.
              </p>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleQueueCampaign}
                  disabled={campaignMutation.isPending || bulkMutation.isPending}
                  className="h-9 border-[#d5d7da] bg-white text-xs font-medium text-[#171717]"
                >
                  <Megaphone className="size-3.5 mr-1.5" />
                  {campaignMutation.isPending ? "Queuing..." : "Queue Throttled Campaign"}
                </Button>
                <Button
                  type="button"
                  onClick={handleDirectSend}
                  disabled={bulkMutation.isPending || campaignMutation.isPending}
                  className="h-9 bg-[#286cf0] hover:bg-[#1f5ad1] text-white text-xs font-medium px-4"
                >
                  <Send className="size-3.5 mr-1.5" />
                  {bulkMutation.isPending
                    ? "Sending..."
                    : targeting.mode === "individual"
                    ? `Send to ${targeting.selectedIds.length || "Selected"}`
                    : `Send Immediately (${targetSummary.effectiveCount})`}
                </Button>
              </div>
            </div>
          </div>
        </PanelCard>
      </div>

      {/* Live Branded Email Card Preview (5 cols) */}
      <div className="xl:col-span-5 space-y-5">
        <PanelCard title="Branded Email Template Preview">
          <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-[#e5e5e5] pb-2 text-xs">
              <div className="flex items-center gap-1.5 font-semibold text-[#171717]">
                {emailType === "notice" ? (
                  <BellRing className="size-4 text-[#286cf0]" />
                ) : emailType === "alert" ? (
                  <ShieldAlert className="size-4 text-[#d97706]" />
                ) : emailType === "agreement" ? (
                  <FileCheck2 className="size-4 text-[#05ac5f]" />
                ) : (
                  <Tag className="size-4 text-[#286cf0]" />
                )}
                <span>QuickPress Official Dispatch</span>
              </div>
              <span className="rounded border border-[#e5e5e5] bg-white px-2 py-0.5 text-[10px] font-semibold uppercase text-[#717680]">
                {emailType}
              </span>
            </div>

            <div className="rounded-lg border border-[#e5e5e5] bg-white p-4 space-y-3 text-xs">
              <div className="text-[11px] text-[#717680] space-y-0.5">
                <p>
                  <strong className="text-[#171717]">Audience:</strong>{" "}
                  {targeting.audience === "all"
                    ? "Customers, Partners & Captains"
                    : targeting.audience.toUpperCase()}
                  {targeting.city !== "all" ? ` · ${targeting.city}` : ""}
                  {targeting.pincode !== "all" ? ` (PIN ${targeting.pincode})` : ""}
                </p>
                {targeting.audience === "customer" && targeting.customerType !== "all" ? (
                  <p>
                    <strong className="text-[#171717]">Customer Cohort:</strong>{" "}
                    {targeting.customerType.replace(/_/g, " ")}
                  </p>
                ) : null}
              </div>

              <div className="border-t border-[#e5e5e5] pt-2.5 space-y-2">
                <p className="text-sm font-semibold text-[#171717]">
                  {subject || "Email subject headline"}
                </p>
                <p className="text-xs text-[#717680] leading-relaxed whitespace-pre-wrap">
                  {message ||
                    "Use the presets or compose any custom offer, official notice, operational alert, or agreement communication for single or bulk delivery."}
                </p>

                {couponCode ? (
                  <div className="rounded-md border border-dashed border-[#05ac5f]/40 bg-[#05ac5f]/10 p-2.5 text-center font-mono text-xs font-semibold text-[#048a4c]">
                    USE VOUCHER CODE: {couponCode}
                  </div>
                ) : null}

                {ctaText ? (
                  <div className="pt-1">
                    <span className="inline-block rounded-md bg-[#286cf0] px-3.5 py-1.5 text-xs font-medium text-white">
                      {ctaText}
                    </span>
                  </div>
                ) : null}
              </div>

              <div className="border-t border-[#e5e5e5] pt-2 text-[10px] text-[#717680]">
                QUICKPRESS TECHNOLOGIES PRIVATE LIMITED · Automated &amp; Audited Dispatch
              </div>
            </div>
          </div>
        </PanelCard>
      </div>
    </div>
  );
}


import {
  AlertCircle,
  ArrowLeft,
  Ban,
  Camera,
  CheckCircle2,
  ChevronRight,
  Clock,
  CreditCard,
  Headphones,
  Loader2,
  MessageSquare,
  Package,
  RefreshCcw,
  ShieldAlert,
  Shirt,
  X,
  type LucideIcon,
} from "lucide-react";
import { Link, useNavigate } from "@tanstack/react-router";
import type { ChangeEvent, RefObject } from "react";

import type {
  DiagnosticAction,
  QuickDiagnoseResult,
  SupportTicket,
  TicketCategory,
} from "@/api/customer/help-api";
import type { OrderRecord } from "@/api/customer/history-api";
import { getStatusBadgeStyle } from "./support-utils";

interface CategoryOption {
  id: string;
  ticketCategory: TicketCategory;
  label: string;
  icon: LucideIcon;
  requiresPhoto?: boolean;
}

const ORDER_CATEGORIES: CategoryOption[] = [
  { id: "delay", ticketCategory: "delay", label: "Pickup / Delivery Delay", icon: Clock },
  { id: "cancel", ticketCategory: "refund", label: "Cancel / Modify Order", icon: Ban },
  {
    id: "wash-quality",
    ticketCategory: "wash-quality",
    label: "Wash / Quality",
    icon: Shirt,
    requiresPhoto: true,
  },
  {
    id: "missing-garment",
    ticketCategory: "missing-garment",
    label: "Missing / Wrong Item",
    icon: Package,
    requiresPhoto: true,
  },
  { id: "payment", ticketCategory: "payment", label: "Billing & Refund", icon: CreditCard },
  { id: "partner-complaint", ticketCategory: "partner-complaint", label: "Store / Captain", icon: ShieldAlert },
];

const GENERAL_CATEGORIES: CategoryOption[] = [
  { id: "payment", ticketCategory: "payment", label: "Payment & Wallet", icon: CreditCard },
  { id: "refund", ticketCategory: "refund", label: "Refund Status", icon: RefreshCcw },
  { id: "partner-complaint", ticketCategory: "partner-complaint", label: "Store / Captain", icon: ShieldAlert },
  { id: "general", ticketCategory: "general", label: "General Inquiry", icon: MessageSquare },
];

const SUB_REASONS: Record<string, string[]> = {
  "wash-quality": [
    "Stains not removed",
    "Fabric damaged / torn",
    "Color bleeding / faded",
    "Improper steam press",
  ],
  "missing-garment": [
    "Item missing from bag",
    "Received wrong garment",
    "Tag or hanger missing",
  ],
  delay: [
    "Captain late for pickup",
    "Delivery slot missed",
    "Unable to reach captain",
  ],
  cancel: [
    "Cancel before pickup",
    "Reschedule pickup slot",
    "Change pickup address",
  ],
  payment: [
    "Double charged on UPI / Card",
    "Refund pending in wallet",
    "Coupon discount missing",
  ],
  refund: [
    "Refund not credited yet",
    "Incorrect refund amount",
    "Cancel & refund request",
  ],
  "partner-complaint": [
    "Store behavior concern",
    "Captain delivery issue",
    "Packaging concern",
  ],
  general: [
    "Quick+ membership help",
    "Pricing or service inquiry",
    "Account or address issue",
  ],
};

interface OrderSupportViewProps {
  order: OrderRecord | null;
  existingOrderTickets: SupportTicket[];
  supportPhone: string;
  selectedIssueKey: string;
  category: TicketCategory;
  subReason: string;
  description: string;
  photos: string[];
  submitting: boolean;
  uploadingPhotos: boolean;
  diagnosing: boolean;
  diagnosis: QuickDiagnoseResult | null;
  executingSelfServe: string | null;
  selfServeBanner: { title: string; message: string; resolved: boolean } | null;
  fileInputRef: RefObject<HTMLInputElement | null>;
  onBack: () => void;
  onSelectIssue: (issueKey: string, ticketCategory: TicketCategory) => void;
  onSelectSubReason: (reason: string) => void;
  onChangeDescription: (value: string) => void;
  onPhotoSelect: (e: ChangeEvent<HTMLInputElement>) => void;
  onRemovePhoto: (index: number) => void;
  onRunSelfServe: (actionKey: string) => void;
  onSubmit: (overrideDescription?: string) => void;
  onOpenTicket: (ticket: SupportTicket) => void;
}

export function OrderSupportView({
  order,
  existingOrderTickets,
  supportPhone,
  selectedIssueKey,
  category,
  subReason,
  description,
  photos,
  submitting,
  uploadingPhotos,
  diagnosing,
  diagnosis,
  executingSelfServe,
  selfServeBanner,
  fileInputRef,
  onBack,
  onSelectIssue,
  onSelectSubReason,
  onChangeDescription,
  onPhotoSelect,
  onRemovePhoto,
  onRunSelfServe,
  onSubmit,
  onOpenTicket,
}: OrderSupportViewProps) {
  const navigate = useNavigate();
  const categories = order ? ORDER_CATEGORIES : GENERAL_CATEGORIES;
  const isPhotoRequired =
    category === "wash-quality" ||
    category === "missing-garment" ||
    Boolean(diagnosis?.requiresPhoto);
  const reasonOptions =
    SUB_REASONS[selectedIssueKey] || SUB_REASONS[category] || SUB_REASONS["general"] || [];

  const handleActionClick = (act: DiagnosticAction) => {
    if (act.kind === "self_serve" && act.actionKey) {
      onRunSelfServe(act.actionKey);
      return;
    }
    if (act.kind === "navigate" && act.targetPath) {
      void navigate({ to: act.targetPath as "/" });
      return;
    }
    if (act.kind === "photo_claim") {
      if (photos.length === 0) {
        fileInputRef.current?.click();
      } else {
        onSubmit();
      }
      return;
    }
    if (act.kind === "escalate") {
      onSubmit();
    }
  };

  return (
    <main className="relative min-h-screen overflow-x-clip bg-[#F8F9FB] text-[#0C0C0C] font-sans pb-16">
      <div className="relative mx-auto w-full max-w-md">
        <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-[#E4E7EC] bg-white px-4 pb-3 pt-[max(0.875rem,calc(env(safe-area-inset-top,0px)+0.5rem))] app-header-safe">
          <button
            type="button"
            aria-label="Back to support hub"
            onClick={onBack}
            className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[#F8F9FB] border border-[#E4E7EC] text-[#0C0C0C] transition-colors hover:bg-[#F1F4F7] active:scale-95 cursor-pointer"
          >
            <ArrowLeft className="size-4.5 stroke-[2]" />
          </button>

          <div className="min-w-0 flex-1">
            <h1 className="truncate text-sm font-bold tracking-tight text-[#0C0C0C]">
              {order ? `Order #${order.id} Help` : "Help & Support Desk"}
            </h1>
            <p className="truncate text-[11px] font-medium text-[#667085]">
              {order ? `${order.store} · ${order.status}` : "Typical response under 2 minutes"}
            </p>
          </div>

          <a
            href={`tel:${supportPhone}`}
            aria-label="Call support"
            className="flex size-9 shrink-0 items-center justify-center rounded-full border border-[#DDE5ED] bg-[#ECFDF3] text-[#048A4C] transition-colors hover:bg-[#D1FADF]"
          >
            <Headphones className="size-4 stroke-[2]" />
          </a>
        </header>

        <div className="px-4 pt-4 space-y-4">
          {order ? (
            <section className="rounded-2xl border border-[#E4E7EC] bg-white p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-[#DDE5ED] bg-[#ECFDF3] text-[#05AC5F]">
                    <Package className="size-4.5 stroke-[2]" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold text-[#0C0C0C] font-mono">
                      #{order.id}
                    </p>
                    <p className="truncate text-[11px] font-medium text-[#667085]">
                      {order.store}
                    </p>
                  </div>
                </div>
                <span className="shrink-0 text-sm font-bold text-[#0C0C0C] tabular-nums font-mono">
                  ₹{order.total}
                </span>
              </div>

              <div className="rounded-xl border border-[#E4E7EC] bg-[#F8F9FB] px-3 py-2 text-[11px] text-[#475467]">
                {order.items.length > 0
                  ? order.items.map((item) => `${item.qty}× ${item.name}`).join(" · ")
                  : order.service}
              </div>

              <div className="flex items-center justify-between pt-0.5 text-[11px]">
                <span className="text-[#667085]">{order.placedOn}</span>
                <Link
                  to="/track/$orderId"
                  params={{ orderId: order.orderId || order.id }}
                  className="font-semibold text-[#05AC5F] hover:text-[#048A4C] flex items-center gap-0.5"
                >
                  <span>Live Track</span>
                  <ChevronRight className="size-3.5" />
                </Link>
              </div>
            </section>
          ) : null}

          {existingOrderTickets.length > 0 ? (
            <section className="space-y-2">
              <p className="px-1 text-[11px] font-semibold uppercase tracking-wider text-[#667085]">
                Ongoing Conversations on This Order
              </p>
              <div className="space-y-2">
                {existingOrderTickets.map((tkt) => {
                  const badge = getStatusBadgeStyle(tkt.status);
                  return (
                    <button
                      key={tkt.id}
                      type="button"
                      onClick={() => onOpenTicket(tkt)}
                      className="flex w-full items-center justify-between gap-3 rounded-2xl border border-[#E4E7EC] bg-white p-3.5 text-left transition-colors hover:border-[#05AC5F] cursor-pointer"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-[#0C0C0C] font-mono">
                            #{tkt.ticketNumber}
                          </span>
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[9px] font-bold uppercase ${badge.className}`}
                          >
                            {badge.label}
                          </span>
                        </div>
                        <p className="mt-1 truncate text-xs font-semibold text-[#344054]">
                          {tkt.subject}
                        </p>
                      </div>
                      <span className="shrink-0 text-[11px] font-bold text-[#05AC5F]">
                        Resume Chat →
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          ) : null}

          {/* Step 1: Zomato-style Problem Selector */}
          <section className="space-y-2">
            <h2 className="px-1 text-[11px] font-semibold uppercase tracking-wider text-[#667085]">
              What do you need help with?
            </h2>
            <div className="grid grid-cols-2 gap-2">
              {categories.map((opt) => {
                const Icon = opt.icon;
                const selected = selectedIssueKey === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onSelectIssue(opt.id, opt.ticketCategory)}
                    className={`flex items-center gap-2.5 rounded-2xl border p-3 text-left transition-colors cursor-pointer ${
                      selected
                        ? "border-2 border-[#05AC5F] bg-[#ECFDF3]/40"
                        : "border-[#E4E7EC] bg-white hover:border-[#CBD5E1]"
                    }`}
                  >
                    <span
                      className={`flex size-8 shrink-0 items-center justify-center rounded-xl border ${
                        selected
                          ? "border-[#A6F4C5] bg-[#ECFDF3] text-[#05AC5F]"
                          : "border-[#E4E7EC] bg-[#F8F9FB] text-[#475467]"
                      }`}
                    >
                      <Icon className="size-4 stroke-[2]" />
                    </span>
                    <div className="min-w-0">
                      <span className="block text-xs font-bold leading-tight text-[#0C0C0C]">
                        {opt.label}
                      </span>
                      {opt.requiresPhoto ? (
                        <span className="mt-0.5 block text-[10px] font-medium text-[#667085]">
                          Photo check
                        </span>
                      ) : null}
                    </div>
                  </button>
                );
              })}
            </div>

            {reasonOptions.length > 0 ? (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {reasonOptions.map((reason) => {
                  const active = subReason === reason;
                  return (
                    <button
                      key={reason}
                      type="button"
                      onClick={() => onSelectSubReason(active ? "" : reason)}
                      className={`rounded-full px-3 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                        active
                          ? "bg-[#05AC5F] text-white"
                          : "border border-[#E4E7EC] bg-white text-[#344054] hover:bg-[#F8F9FB]"
                      }`}
                    >
                      {reason}
                    </button>
                  );
                })}
              </div>
            ) : null}
          </section>

          {/* Step 2: Live Zomato Instant Diagnosis Card */}
          {selfServeBanner ? (
            <section className="rounded-2xl border border-[#A6F4C5] bg-[#ECFDF3] p-4 space-y-1.5">
              <div className="flex items-center gap-2 text-[#048A4C]">
                <CheckCircle2 className="size-4.5 stroke-[2]" />
                <p className="text-xs font-bold">{selfServeBanner.title}</p>
              </div>
              <p className="text-xs leading-relaxed text-[#065F46]">
                {selfServeBanner.message}
              </p>
            </section>
          ) : diagnosing ? (
            <section className="rounded-2xl border border-[#E4E7EC] bg-white p-4 flex items-center gap-3">
              <Loader2 className="size-4.5 animate-spin text-[#05AC5F]" />
              <div>
                <p className="text-xs font-bold text-[#0C0C0C]">Checking live order status...</p>
                <p className="text-[11px] text-[#667085]">
                  Verifying store pickup OTP, captain assignment, and refund eligibility
                </p>
              </div>
            </section>
          ) : diagnosis ? (
            <section
              className={`rounded-2xl border p-4 space-y-3 ${
                diagnosis.severity === "urgent"
                  ? "border-amber-200 bg-amber-50/40"
                  : diagnosis.severity === "warning"
                    ? "border-amber-200 bg-white"
                    : "border-[#E4E7EC] bg-white"
              }`}
            >
              <div className="flex items-start gap-2.5">
                <span
                  className={`mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg border ${
                    diagnosis.severity === "urgent"
                      ? "border-amber-200 bg-amber-100 text-amber-800"
                      : "border-[#DDE5ED] bg-[#ECFDF3] text-[#05AC5F]"
                  }`}
                >
                  <AlertCircle className="size-4 stroke-[2]" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-[#0C0C0C]">{diagnosis.headline}</p>
                  <p className="mt-1 text-[11px] leading-relaxed text-[#475467]">
                    {diagnosis.summary}
                  </p>
                </div>
              </div>

              {diagnosis.facts.length > 0 ? (
                <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-[#E4E7EC] bg-[#F8F9FB] p-2.5">
                  {diagnosis.facts.map((f, i) => (
                    <div key={i} className="min-w-0">
                      <p className="text-[10px] font-medium text-[#667085]">{f.label}</p>
                      <p className="truncate text-[11px] font-semibold text-[#0C0C0C]">{f.value}</p>
                    </div>
                  ))}
                </div>
              ) : null}

              {diagnosis.actions.some((a) => a.kind === "self_serve" || a.kind === "navigate") ? (
                <div className="flex flex-wrap gap-2">
                  {diagnosis.actions
                    .filter((a) => a.kind === "self_serve" || a.kind === "navigate")
                    .map((act) => {
                      const busy = executingSelfServe === act.actionKey;
                      return (
                        <button
                          key={act.id}
                          type="button"
                          disabled={Boolean(executingSelfServe)}
                          onClick={() => handleActionClick(act)}
                          className={`inline-flex h-9 items-center gap-1.5 rounded-xl px-3.5 text-xs font-bold transition-colors cursor-pointer disabled:opacity-50 ${
                            act.variant === "danger"
                              ? "border border-red-200 bg-red-50 text-red-700 hover:bg-red-100"
                              : act.variant === "primary"
                                ? "bg-[#05AC5F] text-white hover:bg-[#048A4C]"
                                : "border border-[#DDE5ED] bg-[#F8F9FB] text-[#0C0C0C] hover:bg-[#F1F4F7]"
                          }`}
                        >
                          {busy ? <Loader2 className="size-3.5 animate-spin" /> : null}
                          <span>{act.label}</span>
                        </button>
                      );
                    })}
                </div>
              ) : null}

              {diagnosis.quickReplies.length > 0 ? (
                <div className="space-y-1.5 pt-0.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-[#667085]">
                    Instant Chat Starters (Tap to Open Chat)
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {diagnosis.quickReplies.map((qr) => (
                      <button
                        key={qr}
                        type="button"
                        disabled={submitting || (isPhotoRequired && photos.length === 0)}
                        onClick={() => {
                          onSelectSubReason(qr);
                          onSubmit(qr);
                        }}
                        className="rounded-full border border-[#DDE5ED] bg-[#F8F9FB] px-3 py-1.5 text-[11px] font-semibold text-[#0C0C0C] transition-colors hover:border-[#05AC5F] hover:bg-[#ECFDF3] disabled:opacity-50 cursor-pointer"
                      >
                        {qr} →
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
            </section>
          ) : null}

          {/* Step 3: Photo Proof & Details Card */}
          <section className="rounded-2xl border border-[#E4E7EC] bg-white p-4 space-y-3.5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold text-[#0C0C0C]">
                {isPhotoRequired ? "Garment Photo Proof" : "Attach Photo (Optional)"}
              </p>
              {isPhotoRequired ? (
                <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                  Required for claim
                </span>
              ) : null}
            </div>

            <input
              type="file"
              ref={fileInputRef}
              onChange={onPhotoSelect}
              accept="image/*"
              multiple
              className="hidden"
            />

            <div className="flex flex-wrap gap-2.5">
              {photos.map((photo, idx) => (
                <div
                  key={idx}
                  className="relative size-18 overflow-hidden rounded-xl border border-[#E4E7EC] bg-[#F8F9FB]"
                >
                  <img src={photo} alt="Issue proof" className="size-full object-cover" />
                  <button
                    type="button"
                    onClick={() => onRemovePhoto(idx)}
                    className="absolute right-1 top-1 rounded-full bg-zinc-900/75 p-1 text-white hover:bg-zinc-900 cursor-pointer"
                    aria-label="Remove photo"
                  >
                    <X className="size-3" />
                  </button>
                </div>
              ))}

              {photos.length < 3 ? (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex size-18 flex-col items-center justify-center rounded-xl border border-dashed border-[#05AC5F] bg-[#ECFDF3]/50 text-[#048A4C] transition-colors hover:bg-[#ECFDF3] cursor-pointer"
                >
                  <Camera className="size-4.5 stroke-[2]" />
                  <span className="mt-1 text-[10px] font-bold">
                    {photos.length === 0 ? "Add Photo" : "Add More"}
                  </span>
                </button>
              ) : null}
            </div>

            <div>
              <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-[#667085]">
                Explain briefly
              </label>
              <textarea
                value={description}
                onChange={(e) => onChangeDescription(e.target.value)}
                placeholder="Write a quick note so our specialist can resolve this right away..."
                rows={3}
                className="w-full rounded-xl border border-[#E4E7EC] bg-[#F8F9FB] p-3 text-xs font-medium text-[#0C0C0C] placeholder:text-[#98A2B3] focus:border-[#05AC5F] focus:bg-white focus:outline-none"
              />
            </div>

            <button
              type="button"
              disabled={submitting}
              onClick={() => onSubmit()}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] text-xs font-bold text-white transition-all active:scale-[0.98] disabled:opacity-50 cursor-pointer"
            >
              {submitting ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  <span>{uploadingPhotos ? "Uploading photo proof..." : "Connecting to specialist..."}</span>
                </>
              ) : (
                <span>Start Live Support Chat →</span>
              )}
            </button>
          </section>
        </div>
      </div>
    </main>
  );
}

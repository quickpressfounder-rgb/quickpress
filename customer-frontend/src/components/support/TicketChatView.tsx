import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  ExternalLink,
  Headphones,
  Loader2,
  Package,
  Search,
  Send,
  Star,
  X,
} from "lucide-react";
import { Link } from "@tanstack/react-router";
import { useState, type ChangeEvent, type RefObject } from "react";

import type { SupportTicket } from "@/api/customer/help-api";
import { getStatusBadgeStyle, getTicketBucket } from "./support-utils";

const QUICK_FOLLOW_UPS = [
  "Any update on this right now?",
  "Please arrange a callback",
  "Thank you, my issue is resolved",
];

interface TicketChatViewProps {
  ticket: SupportTicket;
  supportPhone: string;
  replyText: string;
  replyPhoto: string | null;
  sendingReply: boolean;
  resolving?: boolean;
  previewZoomPhoto: string | null;
  chatBottomRef: RefObject<HTMLDivElement | null>;
  replyFileInputRef: RefObject<HTMLInputElement | null>;
  onBack: () => void;
  onChangeReplyText: (text: string) => void;
  onReplyPhotoSelect: (e: ChangeEvent<HTMLInputElement>) => void;
  onClearReplyPhoto: () => void;
  onSendReply: (overrideText?: string) => void;
  onResolveTicket?: (rating: number, feedback?: string) => void;
  onZoomPhoto: (url: string | null) => void;
}

export function TicketChatView({
  ticket,
  supportPhone,
  replyText,
  replyPhoto,
  sendingReply,
  resolving = false,
  previewZoomPhoto,
  chatBottomRef,
  replyFileInputRef,
  onBack,
  onChangeReplyText,
  onReplyPhotoSelect,
  onClearReplyPhoto,
  onSendReply,
  onResolveTicket,
  onZoomPhoto,
}: TicketChatViewProps) {
  const [showCsat, setShowCsat] = useState(false);
  const [csatRating, setCsatRating] = useState(5);
  const [csatNote, setCsatNote] = useState("");

  const badge = getStatusBadgeStyle(ticket.status);
  const bucket = getTicketBucket(ticket.status);
  const isSolvedOrClosed = bucket === "solved" || bucket === "closed";
  const inProgressOrDone =
    ticket.status === "in-progress" ||
    ticket.status === "awaiting-customer" ||
    isSolvedOrClosed;

  return (
    <main className="relative flex h-dvh flex-col overflow-hidden bg-[#F8F9FB] text-[#0C0C0C] font-sans">
      <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-[#E4E7EC] bg-white px-4 pb-3 pt-[max(0.75rem,calc(env(safe-area-inset-top,0px)+0.5rem))] app-header-safe shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="flex size-9 shrink-0 items-center justify-center rounded-full border border-[#E4E7EC] bg-[#F8F9FB] text-[#0C0C0C] transition-colors hover:bg-[#F1F4F7] active:scale-95 cursor-pointer"
            aria-label="Back to tickets"
          >
            <ArrowLeft className="size-4.5 stroke-[2]" />
          </button>

          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <p className="text-xs font-bold tracking-tight text-[#0C0C0C] font-mono">
                #{ticket.ticketNumber}
              </p>
              <span
                className={`rounded-full border px-2 py-0.5 text-[9px] font-bold uppercase ${badge.className}`}
              >
                {badge.label}
              </span>
            </div>
            <p className="truncate text-[11px] font-medium text-[#667085]">
              {ticket.subject}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {!isSolvedOrClosed && onResolveTicket ? (
            <button
              type="button"
              onClick={() => setShowCsat((v) => !v)}
              className="flex h-8 items-center gap-1 rounded-full border border-[#DDE5ED] bg-[#ECFDF3] px-2.5 text-[11px] font-bold text-[#048A4C] transition-colors hover:bg-[#D1FADF] cursor-pointer"
            >
              <CheckCircle2 className="size-3.5" />
              <span>Resolve</span>
            </button>
          ) : null}

          <a
            href={`tel:${supportPhone}`}
            className="flex size-9 shrink-0 items-center justify-center rounded-full border border-[#DDE5ED] bg-[#ECFDF3] text-[#048A4C] transition-colors hover:bg-[#D1FADF]"
            aria-label="Call Support"
          >
            <Headphones className="size-4 stroke-[2]" />
          </a>
        </div>
      </header>

      {/* Lifecycle Progress */}
      <div className="border-b border-[#E4E7EC] bg-white px-4 py-2.5 shrink-0">
        <div className="flex items-center justify-between gap-2 text-[10px] font-semibold">
          <div className="flex items-center gap-1.5 text-[#05AC5F]">
            <span className="size-2 rounded-full bg-[#05AC5F]" />
            <span>Open</span>
          </div>
          <div className={`h-px flex-1 ${inProgressOrDone ? "bg-[#05AC5F]" : "bg-[#E4E7EC]"}`} />
          <div className={`flex items-center gap-1.5 ${inProgressOrDone ? "text-[#05AC5F]" : "text-[#98A2B3]"}`}>
            <span className={`size-2 rounded-full ${inProgressOrDone ? "bg-[#05AC5F]" : "bg-[#D0D5DD]"}`} />
            <span>In Review</span>
          </div>
          <div className={`h-px flex-1 ${isSolvedOrClosed ? "bg-[#05AC5F]" : "bg-[#E4E7EC]"}`} />
          <div className={`flex items-center gap-1.5 ${isSolvedOrClosed ? "text-[#05AC5F]" : "text-[#98A2B3]"}`}>
            <span className={`size-2 rounded-full ${isSolvedOrClosed ? "bg-[#05AC5F]" : "bg-[#D0D5DD]"}`} />
            <span>Resolved</span>
          </div>
        </div>
      </div>

      {/* Pinned Order Ref Bar */}
      {ticket.orderId || ticket.orderNumber ? (
        <div className="flex items-center justify-between border-b border-[#E4E7EC] bg-[#ECFDF3]/40 px-4 py-2 shrink-0">
          <div className="flex items-center gap-2 text-[11px] font-semibold text-[#0C0C0C]">
            <Package className="size-3.5 text-[#05AC5F]" />
            <span>Order #{ticket.orderNumber || ticket.orderId}</span>
          </div>
          <Link
            to="/track/$orderId"
            params={{ orderId: ticket.orderId || ticket.orderNumber || "" }}
            className="flex items-center gap-1 text-[11px] font-bold text-[#05AC5F] hover:underline"
          >
            <span>View Order</span>
            <ExternalLink className="size-3" />
          </Link>
        </div>
      ) : null}

      {/* Expandable Quick Resolve + CSAT Card */}
      {showCsat && !isSolvedOrClosed && onResolveTicket ? (
        <div className="border-b border-[#A6F4C5] bg-[#ECFDF3] p-3.5 shrink-0 space-y-2.5">
          <div className="flex items-center justify-between">
            <p className="text-xs font-bold text-[#065F46]">Rate support &amp; mark resolved</p>
            <button
              type="button"
              onClick={() => setShowCsat(false)}
              className="text-[#065F46] hover:text-[#0C0C0C] cursor-pointer"
              aria-label="Close rating"
            >
              <X className="size-4" />
            </button>
          </div>
          <div className="flex items-center gap-1.5">
            {[1, 2, 3, 4, 5].map((star) => (
              <button
                key={star}
                type="button"
                onClick={() => setCsatRating(star)}
                className={`flex size-8 items-center justify-center rounded-lg border transition-colors cursor-pointer ${
                  star <= csatRating
                    ? "border-[#05AC5F] bg-[#05AC5F] text-white"
                    : "border-[#DDE5ED] bg-white text-[#98A2B3]"
                }`}
              >
                <Star className="size-4 fill-current" />
              </button>
            ))}
            <span className="ml-1 text-[11px] font-semibold text-[#065F46]">
              {csatRating}/5
            </span>
          </div>
          <div className="flex gap-2">
            <input
              value={csatNote}
              onChange={(e) => setCsatNote(e.target.value)}
              placeholder="Optional feedback..."
              className="h-9 flex-1 rounded-xl border border-[#A6F4C5] bg-white px-3 text-xs text-[#0C0C0C] outline-none placeholder:text-[#98A2B3]"
            />
            <button
              type="button"
              disabled={resolving}
              onClick={() => {
                onResolveTicket(csatRating, csatNote);
                setShowCsat(false);
              }}
              className="h-9 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] px-3.5 text-xs font-bold text-white disabled:opacity-50 cursor-pointer"
            >
              {resolving ? "Saving..." : "Confirm Resolved"}
            </button>
          </div>
        </div>
      ) : null}

      {/* Messages */}
      <div className="flex-1 space-y-3 overflow-y-auto p-4">
        <div className="mx-auto max-w-md rounded-2xl border border-[#E4E7EC] bg-white p-3 text-center">
          <p className="text-xs font-bold text-[#0C0C0C]">{ticket.subject}</p>
          <p className="mt-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#667085]">
            {ticket.categoryLabel} · Priority: {ticket.priority}
          </p>
        </div>

        {ticket.messages?.map((msg) => {
          const isCustomer = msg.author === "customer";
          const isSystem = msg.author === "system";

          if (isSystem) {
            return (
              <div key={msg.id} className="my-1.5 flex justify-center">
                <div className="max-w-[86%] rounded-xl border border-[#E4E7EC] bg-white px-3 py-1.5 text-center text-[11px] font-medium text-[#475467]">
                  {msg.body}
                </div>
              </div>
            );
          }

          const photosList = msg.photos || (msg.attachmentUrl ? [msg.attachmentUrl] : []);

          return (
            <div
              key={msg.id}
              className={`flex flex-col ${isCustomer ? "items-end" : "items-start"}`}
            >
              <div className="flex max-w-[84%] items-end gap-2">
                {!isCustomer ? (
                  <div className="mb-1 flex size-6 shrink-0 items-center justify-center rounded-full border border-[#DDE5ED] bg-[#ECFDF3] text-[#05AC5F]">
                    <Headphones className="size-3" />
                  </div>
                ) : null}

                <div
                  className={`rounded-2xl px-3.5 py-2.5 text-xs ${
                    isCustomer
                      ? "rounded-br-xs bg-[#05AC5F] text-white"
                      : "rounded-bl-xs border border-[#E4E7EC] bg-white text-[#0C0C0C]"
                  }`}
                >
                  {photosList.length > 0 ? (
                    <div className="mb-2 flex flex-wrap gap-1.5">
                      {photosList.map((photoUrl, pIdx) => (
                        <button
                          key={pIdx}
                          type="button"
                          onClick={() => onZoomPhoto(photoUrl)}
                          className="group relative size-20 overflow-hidden rounded-xl border border-black/10 bg-[#F8F9FB] cursor-pointer"
                        >
                          <img
                            src={photoUrl}
                            alt="Garment attachment"
                            className="size-full object-cover transition-transform group-hover:scale-105"
                          />
                          <div className="absolute inset-0 flex items-center justify-center bg-black/25 opacity-0 transition-opacity group-hover:opacity-100">
                            <Search className="size-4 text-white" />
                          </div>
                        </button>
                      ))}
                    </div>
                  ) : null}

                  <p className="leading-relaxed whitespace-pre-wrap">{msg.body}</p>

                  <div
                    className={`mt-1 flex items-center justify-end gap-1 text-[9px] ${
                      isCustomer ? "text-white/80" : "text-[#98A2B3]"
                    }`}
                  >
                    <span>
                      {msg.createdAt
                        ? new Date(msg.createdAt).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })
                        : ""}
                    </span>
                    {isCustomer ? <CheckCircle2 className="size-2.5" /> : null}
                  </div>
                </div>
              </div>
            </div>
          );
        })}

        <div ref={chatBottomRef} />
      </div>

      {/* Solved Notice & Quick Follow-up Pills */}
      {isSolvedOrClosed ? (
        <div className="border-t border-[#A6F4C5] bg-[#ECFDF3] px-4 py-2.5 text-center text-[11px] font-semibold text-[#065F46] shrink-0">
          Marked <strong>{badge.label}</strong>
          {ticket.csatRating ? ` · Rated ${ticket.csatRating}/5 ★` : ""} — Thank you for using QuickPress Care.
        </div>
      ) : (
        <div className="border-t border-[#E4E7EC] bg-white px-3 pt-2 pb-1 shrink-0 overflow-x-auto no-scrollbar">
          <div className="mx-auto flex max-w-md gap-1.5">
            {QUICK_FOLLOW_UPS.map((chip) => (
              <button
                key={chip}
                type="button"
                disabled={sendingReply}
                onClick={() => onSendReply(chip)}
                className="shrink-0 rounded-full border border-[#DDE5ED] bg-[#F8F9FB] px-3 py-1 text-[11px] font-semibold text-[#344054] hover:border-[#05AC5F] hover:text-[#048A4C] cursor-pointer"
              >
                {chip}
              </button>
            ))}
          </div>
        </div>
      )}

      {replyPhoto ? (
        <div className="flex items-center gap-2 border-t border-[#E4E7EC] bg-white px-4 py-2 shrink-0">
          <div className="relative size-14 overflow-hidden rounded-xl border border-[#E4E7EC]">
            <img src={replyPhoto} alt="Pending upload" className="size-full object-cover" />
            <button
              type="button"
              onClick={onClearReplyPhoto}
              className="absolute right-0.5 top-0.5 rounded-full bg-zinc-900/75 p-0.5 text-white cursor-pointer"
            >
              <X className="size-3" />
            </button>
          </div>
          <p className="text-[11px] text-[#667085]">Photo attached to reply</p>
        </div>
      ) : null}

      <footer className="border-t border-[#E4E7EC] bg-white p-3 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))] shrink-0">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSendReply();
          }}
          className="mx-auto flex max-w-md items-center gap-2"
        >
          <input
            type="file"
            ref={replyFileInputRef}
            onChange={onReplyPhotoSelect}
            accept="image/*"
            className="hidden"
          />
          <button
            type="button"
            disabled={isSolvedOrClosed}
            onClick={() => replyFileInputRef.current?.click()}
            className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-[#E4E7EC] bg-[#F8F9FB] text-[#475467] transition-colors hover:bg-[#F1F4F7] disabled:opacity-40 cursor-pointer"
            aria-label="Attach photo"
          >
            <Camera className="size-4" />
          </button>

          <input
            value={replyText}
            onChange={(e) => onChangeReplyText(e.target.value)}
            placeholder={
              isSolvedOrClosed
                ? "Conversation closed"
                : "Type your message..."
            }
            disabled={sendingReply || isSolvedOrClosed}
            className="h-10 flex-1 rounded-xl border border-[#E4E7EC] bg-[#F8F9FB] px-3.5 text-xs font-medium text-[#0C0C0C] outline-none transition-colors placeholder:text-[#98A2B3] focus:border-[#05AC5F] focus:bg-white disabled:opacity-60"
          />

          <button
            type="submit"
            disabled={isSolvedOrClosed || sendingReply || (!replyText.trim() && !replyPhoto)}
            className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] text-white transition-all active:scale-95 disabled:opacity-40 cursor-pointer"
            aria-label="Send message"
          >
            {sendingReply ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Send className="size-4" />
            )}
          </button>
        </form>
      </footer>

      {previewZoomPhoto ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm"
          onClick={() => onZoomPhoto(null)}
        >
          <button
            type="button"
            onClick={() => onZoomPhoto(null)}
            className="absolute right-4 top-4 rounded-full bg-white/20 p-2 text-white hover:bg-white/30 cursor-pointer"
            aria-label="Close photo preview"
          >
            <X className="size-5" />
          </button>
          <img
            src={previewZoomPhoto}
            alt="Zoomed attachment"
            className="max-h-[85vh] max-w-full rounded-2xl object-contain"
          />
        </div>
      ) : null}
    </main>
  );
}

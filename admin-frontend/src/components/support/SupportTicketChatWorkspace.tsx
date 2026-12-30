import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Building2,
  CheckCircle2,
  Clock,
  ExternalLink,
  ImagePlus,
  IndianRupee,
  Lock,
  MapPin,
  MessageSquare,
  Package,
  Paperclip,
  Phone,
  RefreshCw,
  Scale,
  Send,
  ShieldAlert,
  Sparkles,
  Truck,
  User,
  Wallet,
  X,
  ZoomIn,
} from "lucide-react";
import { toast } from "sonner";

import { joinRoom, onRealtimeEvent } from "@/api/core/socket-client";
import { useStaffPermissions } from "@/lib/rbac";
import { Button } from "@/shared/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/dialog";
import { Input } from "@/shared/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/ui/select";
import { Textarea } from "@/shared/ui/textarea";
import { AdminShell } from "../AdminShell";
import { StatusPill } from "../AdminUI";
import { PanelCard } from "../layout/PagePrimitives";
import {
  assignTicket,
  fetchTicketDetail,
  replyToTicket,
  updateTicketStatus,
  uploadAdminSupportPhoto,
  type ChatMessage,
  type TicketDetail,
} from "@/api/support";
import {
  formatSupportDateTime,
  getSupportDeskMeta,
  toSupportTelUri,
  toSupportWaUrl,
  type SupportDeskKey,
} from "@/lib/support-desks";
import { ResolveTicketDialog, SupportCompensateDialog } from "./SupportDialogs";

type RightPanelTab = "actions" | "context" | "audit";

const CANNED_MACROS = [
  {
    role: "Customer",
    label: "Rider arriving in 8-10 min",
    text: "Our assigned delivery captain is en route to your address and will reach within 8-10 minutes.",
  },
  {
    role: "Customer",
    label: "Wallet refund / credit issued",
    text: "We have credited the refund/compensation amount directly to your QuickPress Wallet. It is ready for immediate use.",
  },
  {
    role: "Partner",
    label: "Store pickup & wash queue synced",
    text: "Your store processing docket and captain dispatch slot have been synchronized by Support Ops.",
  },
  {
    role: "Rider",
    label: "Gate entry / customer reachable assist",
    text: "Support Ops has coordinated with the customer to confirm gate access. Please proceed with verification.",
  },
  {
    role: "Legal",
    label: "Statutory legal acknowledgment",
    text: "Your compliance and vigilance docket has been formally logged by QuickPress Legal Ops and assigned for statutory review.",
  },
  {
    role: "All",
    label: "SLA priority escalation active",
    text: "We have marked your docket on high priority. Our operations supervisor is actively tracking resolution.",
  },
];

const LIFECYCLE_STATUSES = [
  "Open",
  "In progress",
  "Awaiting customer",
  "Escalated",
] as const;

async function fileToCompressedDataUrl(file: File): Promise<string> {
  return await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const raw = String(reader.result || "");
      if (!file.type.startsWith("image/") || raw.length < 350_000) {
        resolve(raw);
        return;
      }
      const img = new Image();
      img.onload = () => {
        const maxDim = 1280;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(raw);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL("image/jpeg", 0.84));
      };
      img.onerror = () => resolve(raw);
      img.src = raw;
    };
    reader.onerror = () => reject(new Error("Could not read selected image"));
    reader.readAsDataURL(file);
  });
}

function resolveDeskKeyFromRole(role?: string): SupportDeskKey {
  const low = String(role || "").toLowerCase();
  if (low.includes("legal") || low.includes("fraud") || low.includes("dpdp")) return "legal";
  if (low.includes("partner")) return "partner";
  if (low.includes("rider") || low.includes("fleet")) return "fleet";
  return "customer";
}

export function SupportTicketChatWorkspace({ ticketId }: { ticketId: string }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const streamEndRef = useRef<HTMLDivElement | null>(null);

  const [rightTab, setRightTab] = useState<RightPanelTab>("actions");
  const [replyBody, setReplyBody] = useState("");
  const [isInternalNote, setIsInternalNote] = useState(false);
  const [attachedPhotos, setAttachedPhotos] = useState<string[]>([]);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [assigneeDraft, setAssigneeDraft] = useState("");
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [resolveTarget, setResolveTarget] = useState<"Resolved" | "Closed" | null>(null);
  const [compensateOpen, setCompensateOpen] = useState(false);
  const { canPay } = useStaffPermissions();
  const allowCompensate = canPay("support");

  const {
    data: detail,
    isLoading,
    isFetching,
    refetch,
  } = useQuery<TicketDetail | null>({
    queryKey: ["admin-support-ticket", ticketId],
    queryFn: () => fetchTicketDetail(ticketId),
    refetchInterval: 10_000,
    staleTime: 4_000,
  });

  const ticket = detail?.ticket;
  const chat: ChatMessage[] = detail?.chat ?? [];
  const deskKey = resolveDeskKeyFromRole(ticket?.role);
  const deskMeta = getSupportDeskMeta(deskKey);

  useEffect(() => {
    if (ticket?.assignee) {
      setAssigneeDraft(ticket.assignee);
    }
  }, [ticket?.assignee]);

  // Real-time Socket.IO listener for instant chat & status updates
  useEffect(() => {
    const leave = joinRoom("admins");
    const refreshTicket = (payload: any) => {
      const incomingId = String(payload?.ticketId || payload?.id || "");
      if (!incomingId || incomingId === ticketId || incomingId === ticket?.id) {
        void queryClient.invalidateQueries({ queryKey: ["admin-support-ticket", ticketId] });
      }
      void queryClient.invalidateQueries({ queryKey: ["admin-support-desk"] });
    };
    const u1 = onRealtimeEvent("admin:support_message", refreshTicket);
    const u2 = onRealtimeEvent("admin:support_ticket_updated", refreshTicket);
    return () => {
      u1();
      u2();
      leave();
    };
  }, [queryClient, ticketId, ticket?.id]);

  // Auto-scroll to newest chat bubble when messages update
  useEffect(() => {
    streamEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [chat.length]);

  const replyMutation = useMutation({
    mutationFn: async () => {
      const trimmed = replyBody.trim();
      if (!trimmed && attachedPhotos.length === 0) {
        throw new Error("Enter a message or attach at least one photo.");
      }
      return await replyToTicket(ticketId, trimmed, isInternalNote, {
        ...(attachedPhotos[0] ? { attachmentUrl: attachedPhotos[0] } : {}),
        ...(attachedPhotos.length > 0 ? { photos: attachedPhotos } : {}),
      });
    },
    onSuccess: async () => {
      setReplyBody("");
      setAttachedPhotos([]);
      setIsInternalNote(false);
      await queryClient.invalidateQueries({ queryKey: ["admin-support-ticket", ticketId] });
      await queryClient.invalidateQueries({ queryKey: ["admin-support-desk"] });
      toast.success(isInternalNote ? "Internal staff note logged." : "Reply sent live.");
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Failed to send reply");
    },
  });

  const statusMutation = useMutation({
    mutationFn: (nextStatus: string) => updateTicketStatus(ticketId, nextStatus),
    onSuccess: async (_, nextStatus) => {
      await queryClient.invalidateQueries({ queryKey: ["admin-support-ticket", ticketId] });
      await queryClient.invalidateQueries({ queryKey: ["admin-support-desk"] });
      toast.success(`Docket status updated to ${nextStatus}`);
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Failed to update status");
    },
  });

  const assignMutation = useMutation({
    mutationFn: (name: string) => assignTicket(ticketId, name),
    onSuccess: async (_, name) => {
      await queryClient.invalidateQueries({ queryKey: ["admin-support-ticket", ticketId] });
      toast.success(`Assigned to ${name}`);
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Failed to assign docket");
    },
  });

  const handlePhotoUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploadingPhoto(true);
    try {
      const remainingSlots = Math.max(0, 6 - attachedPhotos.length);
      const batch = Array.from(files).slice(0, remainingSlots);
      const uploadedUrls: string[] = [];
      for (const file of batch) {
        const dataUrl = await fileToCompressedDataUrl(file);
        const url = await uploadAdminSupportPhoto(dataUrl);
        if (url) uploadedUrls.push(url);
      }
      if (uploadedUrls.length > 0) {
        setAttachedPhotos((prev) => [...prev, ...uploadedUrls].slice(0, 6));
        toast.success(`Uploaded ${uploadedUrls.length} photo${uploadedUrls.length > 1 ? "s" : ""}`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Photo upload failed");
    } finally {
      setUploadingPhoto(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const macroOptions = useMemo(() => {
    const dyn = (detail?.dynamicMacros ?? []).map((m) => ({
      label: m.label,
      text: m.text,
    }));
    const stat = CANNED_MACROS.filter(
      (m) => m.role === "All" || m.role.toLowerCase() === String(ticket?.role || "").toLowerCase()
    ).map((m) => ({ label: m.label, text: m.text }));
    return [...dyn, ...stat];
  }, [detail?.dynamicMacros, ticket?.role]);

  const initialPhotos = useMemo(() => {
    const list: string[] = [];
    if (ticket?.photos?.length) list.push(...ticket.photos);
    if (ticket?.evidenceUrl && !list.includes(ticket.evidenceUrl)) {
      list.push(ticket.evidenceUrl);
    }
    if (ticket?.legalMeta?.evidenceUrl && !list.includes(ticket.legalMeta.evidenceUrl)) {
      list.push(ticket.legalMeta.evidenceUrl);
    }
    return list;
  }, [ticket]);

  const telUri = toSupportTelUri(ticket?.phone);
  const waUrl = toSupportWaUrl(
    ticket?.phone,
    ticket
      ? `Hello ${ticket.raisedBy}, regarding QuickPress docket ${ticket.ticketNumber} (${ticket.subject}): `
      : undefined
  );

  const entityLinkInfo = useMemo(() => {
    if (!ticket) return null;
    if (ticket.entityType === "partner" || (ticket.role === "Partner" && ticket.partnerId)) {
      const pid = ticket.entityId || ticket.partnerId;
      if (pid) {
        return {
          label: "Open Partner Store 360°",
          onOpen: () => void navigate({ to: "/partners/$partnerId", params: { partnerId: pid } }),
        };
      }
    }
    if (ticket.entityType === "rider" || (ticket.role === "Rider" && ticket.riderId)) {
      const rid = ticket.entityId || ticket.riderId;
      if (rid) {
        return {
          label: "Open Captain 360°",
          onOpen: () => void navigate({ to: "/riders/$riderId", params: { riderId: rid } }),
        };
      }
    }
    const cid = ticket.userId || (ticket.entityType === "customer" ? ticket.entityId : undefined);
    if (cid) {
      return {
        label: "Open Customer 360°",
        onOpen: () => void navigate({ to: "/customers/$customerId", params: { customerId: cid } }),
      };
    }
    return null;
  }, [ticket, navigate]);

  return (
    <AdminShell
      title={ticket ? `${ticket.ticketNumber} · ${ticket.subject}` : `Ticket ${ticketId}`}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void navigate({ to: "/support/$desk", params: { desk: deskKey } })}
            className="h-8 border-[#d5d7da] bg-white text-xs font-medium text-[#171717]"
          >
            <ArrowLeft className="size-3.5 mr-1.5" />
            Back to {deskMeta.shortLabel}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void refetch()}
            disabled={isFetching}
            className="h-8 border-[#d5d7da] bg-white text-xs font-medium text-[#171717]"
          >
            <RefreshCw className={`size-3.5 mr-1.5 ${isFetching ? "animate-spin" : ""}`} />
            Sync Chat
          </Button>
        </div>
      }
    >
      {isLoading ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-8 h-[520px] rounded-lg border border-[#e5e5e5] bg-white animate-pulse" />
          <div className="lg:col-span-4 h-[520px] rounded-lg border border-[#e5e5e5] bg-white animate-pulse" />
        </div>
      ) : !ticket ? (
        <PanelCard title="Support Docket Not Found">
          <div className="py-10 text-center space-y-3">
            <p className="text-sm text-[#717680]">
              Docket <span className="font-semibold text-[#171717]">{ticketId}</span> could not be found in Customer, Partner, Fleet, or Legal queues.
            </p>
            <Button
              size="sm"
              onClick={() => void navigate({ to: "/support/$desk", params: { desk: "customer" } })}
              className="bg-[#286cf0] hover:bg-[#1e58cc] text-white"
            >
              Return to Support Desks
            </Button>
          </div>
        </PanelCard>
      ) : (
        <div className="space-y-4">
          {/* Top Docket Context Header */}
          <div className="rounded-lg border border-[#e5e5e5] bg-white px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-md bg-[#286cf0]/10 border border-[#286cf0]/20 px-2 py-0.5 text-xs font-semibold text-[#286cf0] tabular-nums">
                  {ticket.ticketNumber}
                </span>
                <span className="rounded-md bg-[#fafafa] border border-[#e5e5e5] px-2 py-0.5 text-xs font-medium text-[#171717]">
                  {deskMeta.label}
                </span>
                <StatusPill status={ticket.status} />
                <span className="rounded-md border border-[#e5e5e5] bg-white px-2 py-0.5 text-[11px] font-medium text-[#717680]">
                  Priority: {ticket.priority}
                </span>
                <span className="rounded-md border border-[#e5e5e5] bg-white px-2 py-0.5 text-[11px] font-medium text-[#717680]">
                  {ticket.category}
                </span>
              </div>
              <h2 className="text-lg font-semibold text-[#171717] truncate">
                {ticket.subject}
              </h2>
              <p className="text-xs text-[#717680]">
                Raised by <span className="font-medium text-[#171717]">{ticket.raisedBy}</span> ({ticket.phone}) · Created {ticket.createdAt || "—"} · Last activity {formatSupportDateTime(ticket.updated)}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {telUri ? (
                <a
                  href={telUri}
                  className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa]"
                >
                  <Phone className="size-3.5 text-[#286cf0]" />
                  Call
                </a>
              ) : null}
              {waUrl ? (
                <a
                  href={waUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-medium text-emerald-800 hover:bg-emerald-100"
                >
                  WhatsApp
                  <ExternalLink className="size-3" />
                </a>
              ) : null}
              {detail?.activeOrderInfo?.orderId ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    void navigate({
                      to: "/orders/$orderId",
                      params: { orderId: detail.activeOrderInfo!.orderId },
                    })
                  }
                  className="h-8 border-[#d5d7da] bg-white text-xs font-medium text-[#171717]"
                >
                  Order {detail.activeOrderInfo.orderCode}
                  <ExternalLink className="size-3 ml-1" />
                </Button>
              ) : null}
            </div>
          </div>

          {/* 2-Column Split: Left Conversation Stream + Right Tabbed Governance */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* LEFT: Live Chat Thread & Multi-Photo Composer */}
            <div className="lg:col-span-7 xl:col-span-8">
              <PanelCard
                title={`Conversation Thread (${chat.length} messages)`}
                icon={<MessageSquare className="size-4" />}
              >
                {/* Initial Issue Description + Photos */}
                {ticket.description || initialPhotos.length > 0 ? (
                  <div className="mb-4 rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3.5 space-y-2.5">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-[#717680]">
                      Initial Issue Description
                    </div>
                    {ticket.description ? (
                      <p className="text-xs leading-relaxed text-[#171717] whitespace-pre-wrap">
                        {ticket.description}
                      </p>
                    ) : null}
                    {initialPhotos.length > 0 ? (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {initialPhotos.map((url, idx) => (
                          <button
                            key={`${url}-${idx}`}
                            type="button"
                            onClick={() => setLightboxUrl(url)}
                            className="group relative h-20 w-20 overflow-hidden rounded-lg border border-[#e5e5e5] bg-white cursor-pointer"
                          >
                            <img
                              src={url}
                              alt={`Evidence ${idx + 1}`}
                              className="h-full w-full object-cover transition-transform group-hover:scale-105"
                            />
                            <span className="absolute bottom-1 right-1 rounded bg-black/65 p-1 text-white opacity-0 group-hover:opacity-100 transition-opacity">
                              <ZoomIn className="size-3" />
                            </span>
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {/* Scrollable Message Stream */}
                <div className="max-h-[460px] overflow-y-auto space-y-3 rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-4">
                  {chat.length === 0 ? (
                    <div className="py-12 text-center text-xs text-[#717680]">
                      No messages exchanged yet. Send an official reply or attach inspection photos below.
                    </div>
                  ) : (
                    chat.map((msg) => {
                      const msgPhotos =
                        msg.photos && msg.photos.length > 0
                          ? msg.photos
                          : msg.attachmentUrl
                          ? [msg.attachmentUrl]
                          : [];
                      const isInternal = Boolean(msg.isInternal);
                      const isAdmin = msg.me;

                      return (
                        <div
                          key={msg.id}
                          className={`flex ${isAdmin ? "justify-end" : "justify-start"}`}
                        >
                          <div
                            className={`max-w-[85%] rounded-lg px-3.5 py-2.5 text-xs shadow-2xs ${
                              isInternal
                                ? "border border-dashed border-amber-300 bg-amber-50 text-amber-950"
                                : isAdmin
                                ? "border border-[#286cf0]/25 bg-[#286cf0]/10 text-[#171717]"
                                : "border border-[#e5e5e5] bg-white text-[#171717]"
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-3 mb-1">
                              <span className="font-semibold text-[#171717] inline-flex items-center gap-1">
                                {isInternal ? <Lock className="size-3 text-amber-700" /> : null}
                                {msg.author}
                                {isInternal ? (
                                  <span className="ml-1 rounded bg-amber-200/70 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
                                    Internal Note
                                  </span>
                                ) : null}
                              </span>
                              <span className="text-[11px] text-[#717680] tabular-nums">
                                {formatSupportDateTime(msg.at)}
                              </span>
                            </div>

                            {msg.body ? (
                              <p className="leading-relaxed whitespace-pre-wrap text-[#171717]">
                                {msg.body}
                              </p>
                            ) : null}

                            {msgPhotos.length > 0 ? (
                              <div className="mt-2 flex flex-wrap gap-2">
                                {msgPhotos.map((photoUrl, pIdx) => (
                                  <button
                                    key={`${msg.id}-p-${pIdx}`}
                                    type="button"
                                    onClick={() => setLightboxUrl(photoUrl)}
                                    className="group relative h-24 w-24 overflow-hidden rounded-md border border-[#d5d7da] bg-white cursor-pointer"
                                  >
                                    <img
                                      src={photoUrl}
                                      alt={`Attachment ${pIdx + 1}`}
                                      className="h-full w-full object-cover transition-transform group-hover:scale-105"
                                    />
                                    <span className="absolute bottom-1 right-1 rounded bg-black/65 p-1 text-white opacity-0 group-hover:opacity-100 transition-opacity">
                                      <ZoomIn className="size-3" />
                                    </span>
                                  </button>
                                ))}
                              </div>
                            ) : null}

                            {msg.location ? (
                              <button
                                type="button"
                                onClick={() => {
                                  const coords = `${msg.location!.lat.toFixed(5)}, ${msg.location!.lng.toFixed(5)}`;
                                  void navigator.clipboard?.writeText(coords);
                                  toast.success(`GPS coordinates copied (${coords})`);
                                }}
                                className="mt-2 inline-flex items-center gap-1 rounded-md border border-[#d5d7da] bg-white px-2 py-1 text-[11px] font-medium text-[#286cf0] hover:underline cursor-pointer"
                              >
                                <MapPin className="size-3" />
                                {msg.location.address ||
                                  `GPS (${msg.location.lat.toFixed(4)}, ${msg.location.lng.toFixed(4)})`}
                              </button>
                            ) : null}
                          </div>
                        </div>
                      );
                    })
                  )}
                  <div ref={streamEndRef} />
                </div>

                {/* Reply & Multi-Photo Attachment Composer */}
                <div className="mt-4 rounded-lg border border-[#e5e5e5] bg-white p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="inline-flex rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-0.5 text-xs font-medium">
                      <button
                        type="button"
                        onClick={() => setIsInternalNote(false)}
                        className={`px-2.5 py-1 rounded-md cursor-pointer transition-colors ${
                          !isInternalNote
                            ? "bg-[#286cf0] text-white shadow-2xs"
                            : "text-[#717680] hover:text-[#171717]"
                        }`}
                      >
                        Public Reply (Live to App)
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsInternalNote(true)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md cursor-pointer transition-colors ${
                          isInternalNote
                            ? "bg-amber-600 text-white shadow-2xs"
                            : "text-[#717680] hover:text-[#171717]"
                        }`}
                      >
                        <Lock className="size-3" />
                        Internal Staff Note
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {macroOptions.length > 0 ? (
                        <Select
                          onValueChange={(val) =>
                            setReplyBody((prev) => (prev ? `${prev}\n${val}` : val))
                          }
                        >
                          <SelectTrigger className="h-8 w-[200px] border-[#d5d7da] bg-white text-xs text-[#171717]">
                            <Sparkles className="size-3.5 mr-1 text-[#286cf0]" />
                            <SelectValue placeholder="Insert quick macro..." />
                          </SelectTrigger>
                          <SelectContent>
                            {macroOptions.map((macro, idx) => (
                              <SelectItem key={`${macro.label}-${idx}`} value={macro.text}>
                                {macro.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      ) : null}

                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*"
                        multiple
                        className="hidden"
                        onChange={(e) => void handlePhotoUpload(e.target.files)}
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={uploadingPhoto || attachedPhotos.length >= 6}
                        onClick={() => fileInputRef.current?.click()}
                        className="h-8 border-[#d5d7da] bg-white text-xs font-medium text-[#171717]"
                      >
                        <ImagePlus className="size-3.5 mr-1.5 text-[#286cf0]" />
                        {uploadingPhoto
                          ? "Uploading..."
                          : `Attach Photos (${attachedPhotos.length}/6)`}
                      </Button>
                    </div>
                  </div>

                  {/* Uploaded Photo Preview Strip */}
                  {attachedPhotos.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-2.5">
                      {attachedPhotos.map((url, idx) => (
                        <div
                          key={`${url}-${idx}`}
                          className="relative h-16 w-16 overflow-hidden rounded-md border border-[#d5d7da] bg-white"
                        >
                          <img
                            src={url}
                            alt={`Upload preview ${idx + 1}`}
                            className="h-full w-full object-cover"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setAttachedPhotos((prev) => prev.filter((_, i) => i !== idx))
                            }
                            aria-label="Remove attached photo"
                            className="absolute top-0.5 right-0.5 rounded-full bg-black/75 p-0.5 text-white cursor-pointer hover:bg-[#eb4137]"
                          >
                            <X className="size-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : null}

                  <Textarea
                    value={replyBody}
                    onChange={(e) => setReplyBody(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        if (!replyMutation.isPending && (replyBody.trim() || attachedPhotos.length > 0)) {
                          replyMutation.mutate();
                        }
                      }
                    }}
                    placeholder={
                      isInternalNote
                        ? "Write an internal operations note (not visible to customer/partner/rider)..."
                        : "Write your official reply or attach garment/order photos (Enter to send)..."
                    }
                    className={`min-h-[84px] text-xs ${
                      isInternalNote
                        ? "border-amber-300 bg-amber-50/40 focus-visible:ring-amber-400"
                        : "border-[#d5d7da] bg-white"
                    }`}
                  />

                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[11px] text-[#717680]">
                      <Paperclip className="size-3" />
                      Photos sync immediately into customer, partner & rider chat threads
                    </span>
                    <Button
                      size="sm"
                      disabled={
                        replyMutation.isPending ||
                        uploadingPhoto ||
                        (!replyBody.trim() && attachedPhotos.length === 0)
                      }
                      onClick={() => replyMutation.mutate()}
                      className={
                        isInternalNote
                          ? "h-8 bg-amber-600 hover:bg-amber-700 text-white text-xs font-medium"
                          : "h-8 bg-[#286cf0] hover:bg-[#1e58cc] text-white text-xs font-medium"
                      }
                    >
                      <Send className="size-3.5 mr-1.5" />
                      {replyMutation.isPending
                        ? "Sending..."
                        : isInternalNote
                        ? "Log Internal Note"
                        : "Send Reply"}
                    </Button>
                  </div>
                </div>
              </PanelCard>
            </div>

            {/* RIGHT: Tabbed Governance, Context 360° & Audit SLA */}
            <div className="lg:col-span-5 xl:col-span-4 space-y-4">
              {/* Right Panel Workspace Tabs */}
              <div className="grid grid-cols-3 rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-1 gap-1">
                <button
                  type="button"
                  onClick={() => setRightTab("actions")}
                  className={`rounded-md py-2 text-xs font-medium transition-colors cursor-pointer ${
                    rightTab === "actions"
                      ? "bg-white text-[#286cf0] border border-[#e5e5e5] shadow-2xs"
                      : "text-[#717680] hover:text-[#171717]"
                  }`}
                >
                  Status & Actions
                </button>
                <button
                  type="button"
                  onClick={() => setRightTab("context")}
                  className={`rounded-md py-2 text-xs font-medium transition-colors cursor-pointer ${
                    rightTab === "context"
                      ? "bg-white text-[#286cf0] border border-[#e5e5e5] shadow-2xs"
                      : "text-[#717680] hover:text-[#171717]"
                  }`}
                >
                  Context & 360°
                </button>
                <button
                  type="button"
                  onClick={() => setRightTab("audit")}
                  className={`rounded-md py-2 text-xs font-medium transition-colors cursor-pointer ${
                    rightTab === "audit"
                      ? "bg-white text-[#286cf0] border border-[#e5e5e5] shadow-2xs"
                      : "text-[#717680] hover:text-[#171717]"
                  }`}
                >
                  Audit & SLA
                </button>
              </div>

              {rightTab === "actions" ? (
                <div className="space-y-4">
                  {/* Lifecycle Status Controls */}
                  <PanelCard title="Ticket Lifecycle & Resolution">
                    <div className="space-y-3">
                      <div className="flex flex-wrap gap-1.5">
                        {LIFECYCLE_STATUSES.map((st) => {
                          const active = ticket.status === st;
                          return (
                            <button
                              key={st}
                              type="button"
                              disabled={statusMutation.isPending}
                              onClick={() => statusMutation.mutate(st)}
                              className={`rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                                active
                                  ? "border-[#286cf0] bg-[#286cf0] text-white"
                                  : "border-[#e5e5e5] bg-white text-[#171717] hover:bg-[#fafafa]"
                              }`}
                            >
                              {st}
                            </button>
                          );
                        })}
                      </div>

                      <div className="grid grid-cols-2 gap-2 pt-1 border-t border-[#e5e5e5]">
                        <Button
                          size="sm"
                          onClick={() => setResolveTarget("Resolved")}
                          className="h-8 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium"
                        >
                          <CheckCircle2 className="size-3.5 mr-1.5" />
                          Mark Resolved
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setResolveTarget("Closed")}
                          className="h-8 border-[#d5d7da] bg-white text-xs font-medium text-[#171717]"
                        >
                          Close Docket
                        </Button>
                      </div>
                    </div>
                  </PanelCard>

                  {/* Staff Owner Assignment */}
                  <PanelCard title="Desk Ownership">
                    <div className="flex items-center gap-2">
                      <Input
                        value={assigneeDraft}
                        onChange={(e) => setAssigneeDraft(e.target.value)}
                        placeholder="Staff assignee name"
                        className="h-8 border-[#d5d7da] bg-white text-xs"
                      />
                      <Button
                        size="sm"
                        disabled={
                          assignMutation.isPending ||
                          !assigneeDraft.trim() ||
                          assigneeDraft.trim() === ticket.assignee
                        }
                        onClick={() => assignMutation.mutate(assigneeDraft.trim())}
                        className="h-8 bg-[#286cf0] hover:bg-[#1e58cc] text-white text-xs font-medium shrink-0"
                      >
                        {assignMutation.isPending ? "Saving..." : "Assign"}
                      </Button>
                    </div>
                  </PanelCard>

                  {/* Wallet Goodwill Credit / Compensation */}
                  <PanelCard
                    title="Wallet Compensation"
                    icon={<IndianRupee className="size-4 text-[#00a85b]" />}
                  >
                    <div className="space-y-3">
                      <div className="flex items-center justify-between rounded-lg border border-[#e5e5e5] bg-[#fafafa] px-3 py-2.5">
                        <span className="text-xs text-[#717680]">Total Credited</span>
                        <span className="text-base font-semibold text-[#171717] tabular-nums">
                          ₹{Number(ticket.compensationAmount || 0).toLocaleString("en-IN")}
                        </span>
                      </div>
                      <Button
                        size="sm"
                        disabled={!allowCompensate}
                        title={!allowCompensate ? "Requires support:payment permission" : "Credit Wallet Compensation"}
                        onClick={() => {
                          if (!allowCompensate) {
                            toast.error("Requires support:payment permission");
                            return;
                          }
                          setCompensateOpen(true);
                        }}
                        className="w-full h-8 bg-[#286cf0] hover:bg-[#1e58cc] text-white text-xs font-medium disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        <Wallet className="size-3.5 mr-1.5" />
                        {allowCompensate ? "Credit Wallet Compensation" : "Compensation Locked (Read-Only)"}
                      </Button>
                    </div>
                  </PanelCard>
                </div>
              ) : null}

              {rightTab === "context" ? (
                <div className="space-y-4">
                  {/* Linked Entity 360 Card */}
                  <PanelCard
                    title="Requester 360° Profile"
                    icon={
                      deskKey === "partner" ? (
                        <Building2 className="size-4" />
                      ) : deskKey === "fleet" ? (
                        <Truck className="size-4" />
                      ) : (
                        <User className="size-4" />
                      )
                    }
                  >
                    <div className="space-y-2.5 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="text-[#717680]">Name</span>
                        <span className="font-semibold text-[#171717]">
                          {detail?.customer360?.name || ticket.raisedBy}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-[#717680]">Phone</span>
                        <span className="font-medium text-[#171717] tabular-nums">
                          {detail?.customer360?.phone || ticket.phone}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-[#717680]">City</span>
                        <span className="font-medium text-[#171717]">
                          {detail?.customer360?.city || ticket.city || "Kasganj"}
                        </span>
                      </div>
                      {detail?.customer360 ? (
                        <>
                          <div className="flex items-center justify-between">
                            <span className="text-[#717680]">Wallet Balance</span>
                            <span className="font-semibold text-[#00a85b] tabular-nums">
                              ₹{Number(detail.customer360.walletBalance || 0).toLocaleString("en-IN")}
                            </span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-[#717680]">Lifetime Orders</span>
                            <span className="font-medium text-[#171717] tabular-nums">
                              {detail.customer360.totalOrders}
                            </span>
                          </div>
                        </>
                      ) : null}

                      {entityLinkInfo ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={entityLinkInfo.onOpen}
                          className="w-full mt-2 h-8 border-[#d5d7da] bg-white text-xs font-medium text-[#286cf0]"
                        >
                          {entityLinkInfo.label}
                          <ExternalLink className="size-3 ml-1.5" />
                        </Button>
                      ) : null}
                    </div>
                  </PanelCard>

                  {/* Linked Order Card */}
                  {detail?.activeOrderInfo || (ticket.refOrder && ticket.refOrder !== "—") ? (
                    <PanelCard title="Linked Order Dossier" icon={<Package className="size-4" />}>
                      <div className="space-y-2 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="text-[#717680]">Order Code</span>
                          <span className="font-semibold text-[#286cf0] tabular-nums">
                            {detail?.activeOrderInfo?.orderCode || ticket.refOrder}
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-[#717680]">Status</span>
                          <StatusPill
                            status={
                              detail?.activeOrderInfo?.status || ticket.orderStatus || "In Progress"
                            }
                          />
                        </div>
                        {detail?.activeOrderInfo ? (
                          <>
                            <div className="flex items-center justify-between">
                              <span className="text-[#717680]">Order Total</span>
                              <span className="font-semibold text-[#171717] tabular-nums">
                                ₹{Number(detail.activeOrderInfo.grandTotal || 0).toLocaleString("en-IN")}
                              </span>
                            </div>
                            <div className="flex items-center justify-between">
                              <span className="text-[#717680]">Partner Store</span>
                              <span className="font-medium text-[#171717]">
                                {detail.activeOrderInfo.partnerName || "—"}
                              </span>
                            </div>
                            <div className="flex items-center justify-between">
                              <span className="text-[#717680]">Captain</span>
                              <span className="font-medium text-[#171717]">
                                {detail.activeOrderInfo.riderName || "—"}
                              </span>
                            </div>
                            {detail.activeOrderInfo.itemsSummary ? (
                              <div className="rounded-md border border-[#e5e5e5] bg-[#fafafa] p-2 text-[11px] text-[#717680]">
                                {detail.activeOrderInfo.itemsSummary}
                              </div>
                            ) : null}
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                void navigate({
                                  to: "/orders/$orderId",
                                  params: { orderId: detail.activeOrderInfo!.orderId },
                                })
                              }
                              className="w-full mt-1 h-8 border-[#d5d7da] bg-white text-xs font-medium text-[#286cf0]"
                            >
                              Open Full Order 360°
                              <ExternalLink className="size-3 ml-1.5" />
                            </Button>
                          </>
                        ) : null}
                      </div>
                    </PanelCard>
                  ) : null}

                  {/* Legal & Compliance Dossier Card */}
                  {deskKey === "legal" || ticket.legalMeta ? (
                    <PanelCard title="Legal & Compliance Record" icon={<Scale className="size-4" />}>
                      <div className="space-y-2 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="text-[#717680]">Legal Classification</span>
                          <span className="font-semibold text-[#171717]">
                            {ticket.legalMeta?.legalType || ticket.legalType || ticket.category}
                          </span>
                        </div>
                        {ticket.legalMeta?.statutoryDeadline || ticket.statutoryDeadline ? (
                          <div className="flex items-center justify-between">
                            <span className="text-[#717680]">Statutory Deadline</span>
                            <span className="font-semibold text-[#eb4137] tabular-nums">
                              {ticket.legalMeta?.statutoryDeadline || ticket.statutoryDeadline}
                            </span>
                          </div>
                        ) : null}
                        {ticket.legalMeta?.suspectInfo ? (
                          <div className="rounded-md border border-[#eb4137]/25 bg-[#eb4137]/5 p-2 text-[11px] text-[#171717]">
                            <span className="font-semibold inline-flex items-center gap-1 text-[#b42318]">
                              <ShieldAlert className="size-3" /> Suspect Handle:
                            </span>{" "}
                            {ticket.legalMeta.suspectInfo}
                          </div>
                        ) : null}
                      </div>
                    </PanelCard>
                  ) : null}
                </div>
              ) : null}

              {rightTab === "audit" ? (
                <div className="space-y-4">
                  <PanelCard title="Resolution Audit" icon={<CheckCircle2 className="size-4" />}>
                    {ticket.resolvedAt || ticket.resolutionReason ? (
                      <div className="space-y-2 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="text-[#717680]">Resolved By</span>
                          <span className="font-semibold text-[#171717]">
                            {ticket.resolvedBy || "Admin"}
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-[#717680]">Resolved At</span>
                          <span className="font-medium text-[#171717] tabular-nums">
                            {ticket.resolvedAt || "—"}
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-[#717680]">Reason</span>
                          <span className="font-medium text-[#171717]">
                            {ticket.resolutionReason || "—"}
                          </span>
                        </div>
                        {ticket.resolutionNotes ? (
                          <div className="rounded-md border border-[#e5e5e5] bg-[#fafafa] p-2.5 text-[11px] text-[#171717]">
                            {ticket.resolutionNotes}
                          </div>
                        ) : null}
                      </div>
                    ) : (
                      <p className="text-xs text-[#717680]">
                        Docket is still active. Final resolution reason and operator identity are recorded once resolved or closed.
                      </p>
                    )}
                  </PanelCard>

                  <PanelCard title="SLA & Chronology" icon={<Clock className="size-4" />}>
                    <div className="space-y-2 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="text-[#717680]">Docket ID</span>
                        <span className="font-semibold text-[#171717] tabular-nums">
                          {ticket.ticketNumber}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-[#717680]">Assigned Operator</span>
                        <span className="font-medium text-[#171717]">{ticket.assignee}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-[#717680]">Total Exchanges</span>
                        <span className="font-medium text-[#171717] tabular-nums">
                          {chat.length} messages
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-[#717680]">Wallet Credited</span>
                        <span className="font-semibold text-[#00a85b] tabular-nums">
                          ₹{Number(ticket.compensationAmount || 0).toLocaleString("en-IN")}
                        </span>
                      </div>
                    </div>
                  </PanelCard>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      )}

      {/* Photo Lightbox Preview Modal */}
      <Dialog open={Boolean(lightboxUrl)} onOpenChange={(v) => (!v ? setLightboxUrl(null) : null)}>
        <DialogContent className="sm:max-w-[760px] bg-white border-[#e5e5e5]">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold text-[#171717]">
              Attachment Preview
            </DialogTitle>
          </DialogHeader>
          {lightboxUrl ? (
            <div className="space-y-3">
              <div className="max-h-[70vh] overflow-hidden rounded-lg border border-[#e5e5e5] bg-[#fafafa] flex items-center justify-center">
                <img
                  src={lightboxUrl}
                  alt="Full attachment preview"
                  className="max-h-[68vh] w-auto object-contain"
                />
              </div>
              <div className="flex justify-end">
                <a
                  href={lightboxUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#286cf0] hover:underline"
                >
                  Open original image
                  <ExternalLink className="size-3.5" />
                </a>
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      {ticket && resolveTarget ? (
        <ResolveTicketDialog
          open={Boolean(resolveTarget)}
          ticketId={ticket.id}
          ticketNumber={ticket.ticketNumber}
          targetStatus={resolveTarget}
          onClose={() => setResolveTarget(null)}
        />
      ) : null}

      {ticket ? (
        <SupportCompensateDialog
          open={compensateOpen}
          ticketId={ticket.id}
          ticketNumber={ticket.ticketNumber}
          recipientName={ticket.raisedBy}
          onClose={() => setCompensateOpen(false)}
        />
      ) : null}
    </AdminShell>
  );
}


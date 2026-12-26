import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  AlertCircle,
  ArrowLeft,
  Bike,
  BookOpen,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Compass,
  Headphones,
  Loader2,
  Mail,
  MessageSquare,
  Package,
  PhoneCall,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Shirt,
  Star,
  Store,
  Wallet,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { PartnerLayout } from "../components/layout/PartnerLayout";
import { BottomSelect } from "../components/common/MobileSelectSheet";
import { useLanguage } from "../lib/i18n";
import { subscribePartnerSupport } from "../lib/partner-socket";
import { partnerRoutes } from "../navigation/partner-routes";
import { usePartnerOrders } from "../context/PartnerOrdersContext";
import {
  PARTNER_TUTORIAL_LAUNCH_KEY,
  PartnerTutorialCardsModal,
} from "../components/tutorial/PartnerSpotlightTour";
import {
  createPartnerTicket,
  executePartnerSelfServe,
  fetchPartnerTicketDetail,
  fetchPartnerTickets,
  ORDER_HELP_TOPICS,
  quickDiagnosePartnerIssue,
  replyPartnerTicket,
  resolvePartnerTicket,
  uploadPartnerSupportPhoto,
  type OrderHelpTopic,
  type PartnerDiagnosticAction,
  type PartnerQuickDiagnoseResult,
  type SupportTicket,
  type TicketCategory,
  type TicketPriority,
} from "../api/partner/partner-help-api";

const FAQ_ITEMS = [
  {
    q: "How does store payout settlement work?",
    a: "Completed delivered orders aggregate automatically into weekly 7-day settlement cycles directly to your verified bank account via IMPS/NEFT with full GST, TDS, and commission ledgers.",
  },
  {
    q: "What if a customer is unreachable at delivery doorstep?",
    a: "Captains wait at the location and attempt secure caller relay calls. Log an unreachable checkpoint in Order Help so your store SLA score remains protected before return.",
  },
  {
    q: "How do I hand over packed orders to the Delivery Captain?",
    a: "Mark the order Ready when packed. Verify the Captain's 4-digit Dispatch Code in your Partner console before handing over the garment bag.",
  },
  {
    q: "What if items inside a received bag mismatch the booking count?",
    a: "Pause wash immediately. Select the order in Help & Support, tap Garment Count / Item Discrepancy, upload a clear bag photo, and start live chat for mediated protection.",
  },
  {
    q: "How do I pause new incoming orders during peak wash hours?",
    a: "Toggle your store switch from Online to Offline from the dashboard header. Existing orders stay active while new customer orders pause.",
  },
  {
    q: "How do I order branded packaging bags and garment tags?",
    a: "Tap Packaging Supplies under Store & Payout help to raise a fulfillment request; refills dispatch within 24 hours.",
  },
];

const QUICK_FOLLOW_UPS = [
  "Captain has not arrived at store yet",
  "Order packed and ready at counter",
  "Need payout calculation breakdown",
];

function getTicketStatusStyle(rawStatus?: string): { label: string; className: string } {
  const s = String(rawStatus || "open").toLowerCase();
  if (s === "resolved" || s === "closed") {
    return {
      label: "Resolved",
      className: "border-[#A6F4C5] bg-[#ECFDF3] text-[#048A4C]",
    };
  }
  if (s === "in-progress" || s === "in_review") {
    return {
      label: "In Review",
      className: "border-amber-200 bg-amber-50 text-amber-800",
    };
  }
  return {
    label: "Open",
    className: "border-[#DDE5ED] bg-[#F8F9FB] text-[#0C0C0C]",
  };
}

export function PartnerHelpScreen() {
  const { t, formatLocaleDate } = useLanguage();
  const navigate = useNavigate();
  const { orders, refresh } = usePartnerOrders();

  const [activeTab, setActiveTab] = useState<"order_help" | "store_help" | "tickets" | "faqs">("order_help");
  const [showTutorialModal, setShowTutorialModal] = useState(false);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [loadingTickets, setLoadingTickets] = useState(false);

  // Active Chat Ticket View
  const [activeChatTicket, setActiveChatTicket] = useState<SupportTicket | null>(null);
  const [replyText, setReplyText] = useState("");
  const [replyPhoto, setReplyPhoto] = useState<string | null>(null);
  const [sendingReply, setSendingReply] = useState(false);
  const [resolvingTicket, setResolvingTicket] = useState(false);
  const [showCsatBox, setShowCsatBox] = useState(false);
  const [csatRating, setCsatRating] = useState(5);
  const [csatNote, setCsatNote] = useState("");
  const [zoomPhoto, setZoomPhoto] = useState<string | null>(null);
  const chatBottomRef = useRef<HTMLDivElement | null>(null);
  const replyFileInputRef = useRef<HTMLInputElement | null>(null);

  // Guided Zomato Order & Topic Diagnosis
  const [selectedOrderCode, setSelectedOrderCode] = useState<string>("");
  const [selectedTopic, setSelectedTopic] = useState<OrderHelpTopic>(ORDER_HELP_TOPICS[0]!);
  const [diagnosing, setDiagnosing] = useState(false);
  const [diagnosis, setDiagnosis] = useState<PartnerQuickDiagnoseResult | null>(null);
  const [executingSelfServe, setExecutingSelfServe] = useState<string | null>(null);
  const [selfServeBanner, setSelfServeBanner] = useState<{ title: string; message: string } | null>(null);

  // Escalation composer
  const [issueNote, setIssueNote] = useState("");
  const [photos, setPhotos] = useState<string[]>([]);
  const [isCreatingChat, setIsCreatingChat] = useState(false);
  const issueFileRef = useRef<HTMLInputElement | null>(null);

  // FAQ search
  const [faqSearch, setFaqSearch] = useState("");
  const [expandedFaq, setExpandedFaq] = useState<number | null>(null);

  const loadTickets = useCallback(async () => {
    setLoadingTickets(true);
    try {
      const data = await fetchPartnerTickets();
      setTickets(data);
    } catch {
      toast.error(t("Failed to load support tickets.", "Failed to load support tickets."));
    } finally {
      setLoadingTickets(false);
    }
  }, [t]);

  useEffect(() => {
    void loadTickets();
  }, [loadTickets]);

  // Select first active/recent order cleanly
  useEffect(() => {
    if (!selectedOrderCode && orders.length > 0 && orders[0]?.code) {
      setSelectedOrderCode(orders[0].code);
    }
  }, [orders, selectedOrderCode]);

  const selectedOrder = useMemo(
    () =>
      orders.find(
        (o) =>
          o.code?.toLowerCase() === selectedOrderCode.toLowerCase() ||
          o.id?.toLowerCase() === selectedOrderCode.toLowerCase(),
      ) || null,
    [orders, selectedOrderCode],
  );

  // Live Diagnosis trigger
  const runDiagnose = useCallback(
    async (topic: OrderHelpTopic, ordCode?: string, ordId?: string) => {
      setDiagnosing(true);
      setSelfServeBanner(null);
      try {
        const res = await quickDiagnosePartnerIssue({
          issueType: topic.issueKey,
          orderId: ordId || ordCode || undefined,
          orderNumber: ordCode || undefined,
        });
        setDiagnosis(res);
      } catch {
        setDiagnosis(null);
      } finally {
        setDiagnosing(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (activeTab === "order_help") {
      void runDiagnose(selectedTopic, selectedOrder?.code || selectedOrderCode, selectedOrder?.id);
    }
  }, [activeTab, selectedTopic, selectedOrder?.code, selectedOrder?.id, selectedOrderCode, runDiagnose]);

  // Real-time Socket.IO listener for incoming admin messages & ticket updates
  useEffect(() => {
    const unsub = subscribePartnerSupport((ev) => {
      if (activeChatTicket?.id && (!ev?.ticketId || ev.ticketId === activeChatTicket.id)) {
        fetchPartnerTicketDetail(activeChatTicket.id)
          .then((fresh) => setActiveChatTicket(fresh))
          .catch(() => {});
      }
      void loadTickets();
    });
    return unsub;
  }, [activeChatTicket?.id, loadTickets]);

  // Light polling fallback only while viewing open chat
  useEffect(() => {
    if (!activeChatTicket?.id) return;
    const id = activeChatTicket.id;
    const timer = window.setInterval(() => {
      fetchPartnerTicketDetail(id)
        .then((fresh) => setActiveChatTicket((curr) => (curr?.id === id ? fresh : curr)))
        .catch(() => {});
    }, 8000);
    return () => window.clearInterval(timer);
  }, [activeChatTicket?.id]);

  useEffect(() => {
    if (activeChatTicket?.id) {
      chatBottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [activeChatTicket?.id, activeChatTicket?.replies?.length]);

  const handlePhotoUploadSelection = (
    e: React.ChangeEvent<HTMLInputElement>,
    target: "issue" | "reply",
  ) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    Array.from(files).forEach((file) => {
      if (!file.type.startsWith("image/")) {
        toast.error("Please choose an image file.");
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === "string") {
          const val = reader.result;
          if (target === "reply") {
            setReplyPhoto(val);
          } else {
            setPhotos((prev) => [...prev, val].slice(0, 3));
          }
        }
      };
      reader.readAsDataURL(file);
    });
    e.target.value = "";
  };

  const handleSelfServeAction = async (act: PartnerDiagnosticAction) => {
    if (act.kind === "self_serve" && act.actionKey) {
      setExecutingSelfServe(act.actionKey);
      try {
        const res = await executePartnerSelfServe({
          actionKey: act.actionKey,
          orderId: selectedOrder?.id || selectedOrder?.code || selectedOrderCode || null,
          ...(issueNote.trim() ? { reason: issueNote.trim() } : {}),
        });
        setSelfServeBanner({ title: res.title, message: res.message });
        toast.success(res.title);
        void refresh();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Could not complete action.");
      } finally {
        setExecutingSelfServe(null);
      }
      return;
    }
    if (act.kind === "photo_claim" && photos.length === 0) {
      issueFileRef.current?.click();
      return;
    }
    void handleStartLiveChat();
  };

  const handleStartLiveChat = async (override?: {
    category?: TicketCategory;
    categoryLabel?: string;
    subject?: string;
    description?: string;
    priority?: TicketPriority;
  }) => {
    const requiresPhoto = Boolean(selectedTopic.requiresPhoto || diagnosis?.requiresPhoto);
    if (!override && requiresPhoto && photos.length === 0) {
      toast.error(t("Attach at least 1 garment/bag photo to protect your store.", "Attach at least 1 garment/bag photo to protect your store."));
      return;
    }

    setIsCreatingChat(true);
    try {
      const uploadedPhotos: string[] = [];
      for (const p of photos) {
        try {
          uploadedPhotos.push(await uploadPartnerSupportPhoto(p));
        } catch {
          uploadedPhotos.push(p);
        }
      }

      const orderRef = selectedOrder?.code || selectedOrderCode;
      const subject =
        override?.subject ||
        `${selectedTopic.title}${orderRef ? ` · #${orderRef}` : ""}`;
      const description =
        override?.description ||
        issueNote.trim() ||
        `${selectedTopic.shortDesc}${orderRef ? ` (Order #${orderRef})` : ""}`;

      const created = await createPartnerTicket({
        category: override?.category || selectedTopic.category,
        categoryLabel: override?.categoryLabel || selectedTopic.title,
        ...(orderRef ? { orderCode: orderRef } : {}),
        ...(selectedOrder?.id ? { orderId: selectedOrder.id } : {}),
        subject,
        description,
        priority: override?.priority || selectedTopic.defaultPriority,
        ...(uploadedPhotos[0] ? { attachmentUrl: uploadedPhotos[0] } : {}),
        ...(uploadedPhotos.length ? { photos: uploadedPhotos } : {}),
        ...(diagnosis?.snapshot ? { diagnosticSnapshot: diagnosis.snapshot } : {}),
      });

      setTickets((prev) => [created, ...prev.filter((x) => x.id !== created.id)]);
      setIssueNote("");
      setPhotos([]);
      setActiveChatTicket(created);
      toast.success(`Live chat #${created.ticketNumber || created.id} started`);
    } catch {
      toast.error(t("Unable to start live chat right now.", "Unable to start live chat right now."));
    } finally {
      setIsCreatingChat(false);
    }
  };

  const handleSendReply = async (quickText?: string) => {
    const body = (quickText ?? replyText).trim() || (replyPhoto ? "Shared counter photo" : "");
    if (!activeChatTicket || (!body && !replyPhoto)) return;

    const pendingId = `pending-${Date.now()}`;
    const pendingMsg = {
      id: pendingId,
      author: "Store Partner",
      role: "Partner",
      body,
      attachmentUrl: replyPhoto,
      photos: replyPhoto ? [replyPhoto] : [],
      at: new Date().toISOString(),
    };
    const prevPhoto = replyPhoto;
    setActiveChatTicket((curr) =>
      curr ? { ...curr, replies: [...(curr.replies || []), pendingMsg] } : curr,
    );
    if (!quickText) setReplyText("");
    setReplyPhoto(null);
    setSendingReply(true);

    try {
      let uploadedUrl: string | undefined;
      if (prevPhoto) {
        try {
          uploadedUrl = await uploadPartnerSupportPhoto(prevPhoto);
        } catch {
          uploadedUrl = prevPhoto;
        }
      }
      await replyPartnerTicket(activeChatTicket.id, {
        body,
        ...(uploadedUrl ? { attachmentUrl: uploadedUrl, photos: [uploadedUrl] } : {}),
      });
      const fresh = await fetchPartnerTicketDetail(activeChatTicket.id);
      setActiveChatTicket(fresh);
      void loadTickets();
    } catch {
      setActiveChatTicket((curr) =>
        curr ? { ...curr, replies: (curr.replies || []).filter((r) => (r.id || r._id) !== pendingId) } : curr,
      );
      toast.error("Failed to send reply");
    } finally {
      setSendingReply(false);
    }
  };

  const handleResolveChat = async () => {
    if (!activeChatTicket) return;
    setResolvingTicket(true);
    try {
      const updated = await resolvePartnerTicket(activeChatTicket.id, {
        rating: csatRating,
        feedback: csatNote,
      });
      setActiveChatTicket(updated);
      setShowCsatBox(false);
      void loadTickets();
      toast.success("Marked resolved. Thank you!");
    } catch {
      toast.error("Could not mark ticket resolved");
    } finally {
      setResolvingTicket(false);
    }
  };

  const openTicketConversation = async (tkt: SupportTicket) => {
    setActiveChatTicket(tkt);
    setShowCsatBox(false);
    try {
      const fresh = await fetchPartnerTicketDetail(tkt.id);
      setActiveChatTicket(fresh);
    } catch {
      // Keep summary card open if offline
    }
  };

  const filteredFaqs = useMemo(() => {
    const items = FAQ_ITEMS.map((item) => ({ q: t(item.q, item.q), a: t(item.a, item.a) }));
    if (!faqSearch.trim()) return items;
    const q = faqSearch.toLowerCase();
    return items.filter((i) => i.q.toLowerCase().includes(q) || i.a.toLowerCase().includes(q));
  }, [faqSearch, t]);

  const activeOpenTicket = useMemo(
    () =>
      tickets.find((tkt) => {
        const st = String(tkt.status || "").toLowerCase();
        return st !== "resolved" && st !== "closed";
      }),
    [tickets],
  );

  // =========================================================================
  // REAL-TIME CONVERSATION SCREEN (Zomato Merchant Chat Style)
  // =========================================================================
  if (activeChatTicket) {
    const badge = getTicketStatusStyle(activeChatTicket.status);
    const isResolved =
      String(activeChatTicket.status || "").toLowerCase() === "resolved" ||
      String(activeChatTicket.status || "").toLowerCase() === "closed";
    const replies = activeChatTicket.replies || [];

    return (
      <PartnerLayout activeTab="profile" title="Support Chat" subtitle={`#${activeChatTicket.ticketNumber || activeChatTicket.id}`}>
        <div className="flex h-[calc(100dvh-56px)] md:h-[calc(100vh-56px)] flex-col bg-[#F8F9FB] text-[#0C0C0C]">
          <header className="flex items-center justify-between gap-3 border-b border-[#E4E7EC] bg-white px-4 py-3 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setActiveChatTicket(null)}
                className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-[#E4E7EC] bg-[#F8F9FB] text-[#0C0C0C] hover:bg-[#F1F4F7] cursor-pointer"
                aria-label="Back to help desk"
              >
                <ArrowLeft className="size-4" />
              </button>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold font-mono text-[#0C0C0C]">
                    #{activeChatTicket.ticketNumber || activeChatTicket.id}
                  </span>
                  <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${badge.className}`}>
                    {badge.label}
                  </span>
                </div>
                <p className="truncate text-[11px] text-[#667085]">{activeChatTicket.subject}</p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {!isResolved ? (
                <button
                  type="button"
                  onClick={() => setShowCsatBox((v) => !v)}
                  className="inline-flex h-8 items-center gap-1 rounded-full border border-[#DDE5ED] bg-[#ECFDF3] px-3 text-[11px] font-bold text-[#048A4C] hover:bg-[#D1FADF] cursor-pointer"
                >
                  <CheckCircle2 className="size-3.5" />
                  <span>Resolve</span>
                </button>
              ) : null}
              <a
                href="tel:+919258730561"
                className="flex size-9 items-center justify-center rounded-full border border-[#DDE5ED] bg-[#ECFDF3] text-[#048A4C]"
                aria-label="Call Partner Support"
              >
                <Headphones className="size-4" />
              </a>
            </div>
          </header>

          {showCsatBox && !isResolved ? (
            <div className="border-b border-[#A6F4C5] bg-[#ECFDF3] p-3.5 shrink-0 space-y-2.5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold text-[#065F46]">Rate Partner Ops &amp; mark resolved</p>
                <button type="button" onClick={() => setShowCsatBox(false)} className="text-[#065F46] cursor-pointer">
                  <X className="size-4" />
                </button>
              </div>
              <div className="flex items-center gap-1.5">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    onClick={() => setCsatRating(star)}
                    className={`flex size-8 items-center justify-center rounded-lg border cursor-pointer ${
                      star <= csatRating
                        ? "border-[#05AC5F] bg-[#05AC5F] text-white"
                        : "border-[#DDE5ED] bg-white text-[#98A2B3]"
                    }`}
                  >
                    <Star className="size-4 fill-current" />
                  </button>
                ))}
                <span className="ml-1 text-xs font-semibold text-[#065F46]">{csatRating}/5</span>
              </div>
              <div className="flex gap-2">
                <input
                  value={csatNote}
                  onChange={(e) => setCsatNote(e.target.value)}
                  placeholder="Optional resolution note..."
                  className="h-9 flex-1 rounded-xl border border-[#A6F4C5] bg-white px-3 text-xs outline-none"
                />
                <button
                  type="button"
                  disabled={resolvingTicket}
                  onClick={() => void handleResolveChat()}
                  className="h-9 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] px-3.5 text-xs font-bold text-white cursor-pointer disabled:opacity-50"
                >
                  {resolvingTicket ? "Saving..." : "Confirm Resolved"}
                </button>
              </div>
            </div>
          ) : null}

          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {activeChatTicket.orderCode ? (
              <div className="mx-auto max-w-2xl rounded-xl border border-[#E4E7EC] bg-white px-3.5 py-2 flex items-center justify-between text-xs">
                <span className="font-semibold text-[#475467]">Linked Order</span>
                <span className="font-bold font-mono text-[#0C0C0C]">#{activeChatTicket.orderCode}</span>
              </div>
            ) : null}

            {replies.length === 0 ? (
              <div className="mx-auto max-w-md rounded-2xl border border-[#E4E7EC] bg-white p-4 text-center text-xs text-[#475467]">
                <p className="font-bold text-[#0C0C0C]">{activeChatTicket.description}</p>
                {activeChatTicket.supportReply ? (
                  <p className="mt-2 border-t border-[#F1F4F7] pt-2 text-[#048A4C]">{activeChatTicket.supportReply}</p>
                ) : null}
              </div>
            ) : (
              replies.map((msg, idx) => {
                const roleLower = String(msg.role || "").toLowerCase();
                const isPartner = roleLower === "partner";
                const isSys = roleLower === "system" || msg.author === "QuickPress Support";
                const msgPhotos = msg.photos || (msg.attachmentUrl ? [msg.attachmentUrl] : []);

                if (isSys && isResolved && String(msg.body || "").includes("Marked resolved")) {
                  return (
                    <div key={msg.id || msg._id || idx} className="flex justify-center">
                      <span className="rounded-full border border-[#A6F4C5] bg-[#ECFDF3] px-3 py-1 text-[11px] font-semibold text-[#065F46]">
                        {msg.body}
                      </span>
                    </div>
                  );
                }

                return (
                  <div
                    key={msg.id || msg._id || idx}
                    className={`flex ${isPartner ? "justify-end" : "justify-start"}`}
                  >
                    <div
                      className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-xs ${
                        isPartner
                          ? "rounded-br-xs bg-[#05AC5F] text-white"
                          : "rounded-bl-xs border border-[#E4E7EC] bg-white text-[#0C0C0C]"
                      }`}
                    >
                      {!isPartner ? (
                        <p className="mb-0.5 text-[10px] font-bold text-[#048A4C]">
                          {msg.author || "Partner Ops"}
                        </p>
                      ) : null}

                      {msgPhotos.length > 0 ? (
                        <div className="mb-2 flex flex-wrap gap-1.5">
                          {msgPhotos.map((src, pIdx) => (
                            <button
                              key={pIdx}
                              type="button"
                              onClick={() => setZoomPhoto(src)}
                              className="size-20 overflow-hidden rounded-xl border border-black/10 cursor-pointer"
                            >
                              <img src={src} alt="Store proof" className="size-full object-cover" />
                            </button>
                          ))}
                        </div>
                      ) : null}

                      <p className="leading-relaxed whitespace-pre-wrap">{msg.body}</p>
                      <p className={`mt-1 text-right text-[9px] ${isPartner ? "text-white/80" : "text-[#98A2B3]"}`}>
                        {msg.at
                          ? new Date(msg.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
                          : ""}
                      </p>
                    </div>
                  </div>
                );
              })
            )}
            <div ref={chatBottomRef} />
          </div>

          {!isResolved ? (
            <div className="border-t border-[#E4E7EC] bg-white px-4 pt-2 pb-1 overflow-x-auto no-scrollbar shrink-0">
              <div className="flex gap-1.5">
                {QUICK_FOLLOW_UPS.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    disabled={sendingReply}
                    onClick={() => void handleSendReply(chip)}
                    className="shrink-0 rounded-full border border-[#DDE5ED] bg-[#F8F9FB] px-3 py-1 text-[11px] font-semibold text-[#344054] hover:border-[#05AC5F] cursor-pointer"
                  >
                    {chip}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="border-t border-[#A6F4C5] bg-[#ECFDF3] px-4 py-2 text-center text-xs font-semibold text-[#065F46] shrink-0">
              Resolved{activeChatTicket.csatRating ? ` · Rated ${activeChatTicket.csatRating}/5 ★` : ""}
            </div>
          )}

          {replyPhoto ? (
            <div className="flex items-center gap-2 border-t border-[#E4E7EC] bg-white px-4 py-2 shrink-0">
              <div className="relative size-12 overflow-hidden rounded-xl border border-[#E4E7EC]">
                <img src={replyPhoto} alt="Reply preview" className="size-full object-cover" />
                <button
                  type="button"
                  onClick={() => setReplyPhoto(null)}
                  className="absolute right-0.5 top-0.5 rounded-full bg-zinc-900/80 p-0.5 text-white cursor-pointer"
                >
                  <X className="size-3" />
                </button>
              </div>
              <span className="text-[11px] text-[#667085]">Photo ready to send</span>
            </div>
          ) : null}

          <footer className="border-t border-[#E4E7EC] bg-white p-3 shrink-0">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSendReply();
              }}
              className="mx-auto flex max-w-3xl items-center gap-2"
            >
              <input
                type="file"
                ref={replyFileInputRef}
                onChange={(e) => handlePhotoUploadSelection(e, "reply")}
                accept="image/*"
                className="hidden"
              />
              <button
                type="button"
                disabled={isResolved}
                onClick={() => replyFileInputRef.current?.click()}
                className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-[#E4E7EC] bg-[#F8F9FB] text-[#475467] hover:bg-[#F1F4F7] disabled:opacity-40 cursor-pointer"
              >
                <Camera className="size-4" />
              </button>
              <input
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                disabled={sendingReply || isResolved}
                placeholder={isResolved ? "Conversation closed" : "Reply to Partner Ops..."}
                className="h-10 flex-1 rounded-xl border border-[#E4E7EC] bg-[#F8F9FB] px-3.5 text-xs text-[#0C0C0C] outline-none focus:border-[#05AC5F] focus:bg-white disabled:opacity-50"
              />
              <button
                type="submit"
                disabled={isResolved || sendingReply || (!replyText.trim() && !replyPhoto)}
                className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] text-white disabled:opacity-40 cursor-pointer"
              >
                {sendingReply ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
              </button>
            </form>
          </footer>

          {zoomPhoto ? (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4"
              onClick={() => setZoomPhoto(null)}
            >
              <img src={zoomPhoto} alt="Enlarged proof" className="max-h-[85vh] max-w-full rounded-2xl object-contain" />
            </div>
          ) : null}
        </div>
      </PartnerLayout>
    );
  }

  // =========================================================================
  // MAIN PARTNER HELP HUB (Clean Zomato Daylight Emerald UI)
  // =========================================================================
  return (
    <PartnerLayout
      activeTab="profile"
      title={t("Help & Support", "Help & Support")}
      subtitle={t("Merchant Desk, Live Order Help & Payouts", "Merchant Desk, Live Order Help & Payouts")}
    >
      <div className="min-h-full bg-[#F8F9FB] pb-28 text-[#0C0C0C]">
        <header className="sticky top-0 md:top-14 z-30 border-b border-[#E4E7EC] bg-white">
          <div className="app-header-safe mx-auto flex max-w-4xl items-center justify-between gap-3 px-4 pb-3 md:px-6 md:pt-3.5">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => navigate({ to: partnerRoutes.profile })}
                aria-label="Back to Profile"
                className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-[#E4E7EC] bg-[#F8F9FB] text-[#0C0C0C] hover:bg-[#F1F4F7] cursor-pointer"
              >
                <ArrowLeft className="size-4" />
              </button>
              <div className="min-w-0">
                <h1 className="truncate text-base font-bold tracking-tight text-[#0C0C0C]">
                  {t("Partner Help Centre", "Partner Help Centre")}
                </h1>
                <p className="text-[11px] font-medium text-[#667085]">
                  Avg response time under 2 minutes
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setSelectedTopic(ORDER_HELP_TOPICS[0]!);
                setActiveTab("order_help");
              }}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] px-3.5 py-2 text-xs font-bold text-white cursor-pointer"
            >
              <Plus className="size-3.5" />
              <span>{t("Get Help", "Get Help")}</span>
            </button>
          </div>
        </header>

        <div className="mx-auto max-w-4xl space-y-4 px-4 pt-4 md:px-6">
          {/* Active Open Ticket Banner */}
          {activeOpenTicket ? (
            <button
              type="button"
              onClick={() => void openTicketConversation(activeOpenTicket)}
              className="flex w-full items-center justify-between gap-3 rounded-2xl border border-[#A6F4C5] bg-[#ECFDF3] p-3.5 text-left transition-colors hover:bg-[#D1FADF]/60 cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#05AC5F] text-white">
                  <MessageSquare className="size-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-[#048A4C]">
                    Active Chat · #{activeOpenTicket.ticketNumber || activeOpenTicket.id}
                  </p>
                  <p className="truncate text-xs font-bold text-[#0C0C0C]">
                    {activeOpenTicket.subject}
                  </p>
                </div>
              </div>
              <span className="shrink-0 rounded-xl bg-[#05AC5F] px-3 py-1.5 text-[11px] font-bold text-white">
                Resume
              </span>
            </button>
          ) : null}

          {/* Contact Bento */}
          <div className="grid grid-cols-3 gap-2.5">
            <a
              href="tel:+919258730561"
              className="rounded-2xl border border-[#E4E7EC] bg-white px-3 py-3 text-center transition-colors hover:border-[#05AC5F]"
            >
              <span className="mx-auto mb-1.5 flex size-8 items-center justify-center rounded-xl border border-[#DDE5ED] bg-[#ECFDF3] text-[#05AC5F]">
                <PhoneCall className="size-4" />
              </span>
              <p className="text-xs font-bold text-[#0C0C0C]">Call 24/7</p>
              <p className="mt-0.5 truncate text-[10.5px] font-medium text-[#048A4C] tabular-nums">
                +91 92587 30561
              </p>
            </a>

            <a
              href="https://wa.me/919258730561?text=Hi%20QuickPress%20Partner%20Support"
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-2xl border border-[#E4E7EC] bg-white px-3 py-3 text-center transition-colors hover:border-[#05AC5F]"
            >
              <span className="mx-auto mb-1.5 flex size-8 items-center justify-center rounded-xl border border-[#DDE5ED] bg-[#ECFDF3] text-[#05AC5F]">
                <MessageSquare className="size-4" />
              </span>
              <p className="text-xs font-bold text-[#0C0C0C]">WhatsApp</p>
              <p className="mt-0.5 truncate text-[10.5px] font-medium text-[#667085]">Merchant Ops</p>
            </a>

            <a
              href="mailto:official.quickpress@gmail.com?subject=Partner%20Support"
              className="rounded-2xl border border-[#E4E7EC] bg-white px-3 py-3 text-center transition-colors hover:border-[#05AC5F]"
            >
              <span className="mx-auto mb-1.5 flex size-8 items-center justify-center rounded-xl border border-[#E4E7EC] bg-[#F8F9FB] text-[#475467]">
                <Mail className="size-4" />
              </span>
              <p className="text-xs font-bold text-[#0C0C0C]">Email Desk</p>
              <p className="mt-0.5 truncate text-[10.5px] font-medium text-[#667085]">official.quickpress</p>
            </a>
          </div>

          {/* Store Operations Tutorial Launcher */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#DDE5ED] bg-white px-4 py-3">
            <div className="flex items-center gap-3 min-w-0">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-[#DDE5ED] bg-[#ECFDF3] text-[#05AC5F]">
                <BookOpen className="size-4" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-bold text-[#0C0C0C]">
                  {t("Store Operations Guide (5 Steps)", "Store Operations Guide (5 Steps)")}
                </p>
                <p className="truncate text-[11px] text-[#667085]">
                  {t("Online switch, 3-min accept SLA, OTP handover & weekly payouts", "Online switch, 3-min accept SLA, OTP handover & weekly payouts")}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setShowTutorialModal(true)}
                className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-[#DDE5ED] bg-[#F8F9FB] hover:bg-[#ECFDF3] px-3 text-[11px] font-bold text-[#0C0C0C] cursor-pointer"
              >
                <span>{t("5-Step Cards", "5-Step Cards")}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  try {
                    window.sessionStorage.setItem(PARTNER_TUTORIAL_LAUNCH_KEY, "spotlight");
                  } catch {
                    // ignore storage errors
                  }
                  navigate({ to: partnerRoutes.dashboard });
                }}
                className="inline-flex h-8 items-center gap-1.5 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] px-3 text-[11px] font-bold text-white cursor-pointer"
              >
                <Compass className="size-3.5" />
                <span>{t("Live Tour", "Live Tour")}</span>
              </button>
            </div>
          </div>

          {/* Segmented Tabs */}
          <div className="flex items-center gap-1 rounded-2xl border border-[#E4E7EC] bg-white p-1 overflow-x-auto no-scrollbar">
            {[
              { id: "order_help", label: "Order Help", icon: Package },
              { id: "store_help", label: "Store & Payout", icon: Store },
              { id: "tickets", label: `Chats (${tickets.length})`, icon: MessageSquare },
              { id: "faqs", label: "FAQs", icon: Clock },
            ].map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id as typeof activeTab)}
                  className={`flex-1 shrink-0 whitespace-nowrap flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs transition-colors cursor-pointer ${
                    active
                      ? "bg-[#05AC5F] text-white font-bold"
                      : "text-[#475467] font-semibold hover:text-[#0C0C0C]"
                  }`}
                >
                  <Icon className="size-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* TAB 1: Zomato Order-First Live Diagnosis + Instant Chat */}
          {activeTab === "order_help" ? (
            <div className="space-y-4">
              {/* Order Selector */}
              <section className="rounded-2xl border border-[#E4E7EC] bg-white p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-bold uppercase tracking-wider text-[#667085]">
                    1. Select Order
                  </p>
                  <span className="text-[11px] font-medium text-[#667085]">
                    {orders.length} order(s) loaded
                  </span>
                </div>
                <BottomSelect
                  value={selectedOrderCode}
                  onChange={setSelectedOrderCode}
                  options={[
                    { value: "", label: "General Store / Non-order Issue" },
                    ...orders.slice(0, 15).map((ord) => ({
                      value: ord.code,
                      label: `#${ord.code} · ${ord.customerName} · ₹${ord.amount ?? ord.total ?? 0} · ${ord.stage}`,
                    })),
                  ]}
                  placeholder="General Store / Non-order Issue"
                  title="Select Order"
                  searchPlaceholder="Search order ID or customer..."
                  searchable={orders.length >= 5}
                  className="h-11 w-full rounded-xl border border-[#E4E7EC] bg-[#F8F9FB] px-3 text-xs font-semibold text-[#0C0C0C] flex items-center justify-between gap-2 text-left cursor-pointer"
                />
              </section>

              {/* Topic Grid */}
              <section className="space-y-2">
                <p className="px-1 text-xs font-bold uppercase tracking-wider text-[#667085]">
                  2. Choose Issue Type
                </p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {ORDER_HELP_TOPICS.map((topic) => {
                    const active = selectedTopic.id === topic.id;
                    return (
                      <button
                        key={topic.id}
                        type="button"
                        onClick={() => setSelectedTopic(topic)}
                        className={`rounded-2xl border p-3.5 text-left transition-colors cursor-pointer ${
                          active
                            ? "border-2 border-[#05AC5F] bg-[#ECFDF3]/40"
                            : "border-[#E4E7EC] bg-white hover:border-[#CBD5E1]"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-bold text-[#0C0C0C]">{topic.title}</p>
                          {topic.requiresPhoto ? (
                            <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                              Photo Proof
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-1 text-[11px] leading-relaxed text-[#475467]">
                          {topic.shortDesc}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Live Diagnosis & Self-Serve Card */}
              {selfServeBanner ? (
                <section className="rounded-2xl border border-[#A6F4C5] bg-[#ECFDF3] p-4 space-y-1.5">
                  <div className="flex items-center gap-2 text-[#048A4C]">
                    <CheckCircle2 className="size-4.5" />
                    <p className="text-xs font-bold">{selfServeBanner.title}</p>
                  </div>
                  <p className="text-xs text-[#065F46]">{selfServeBanner.message}</p>
                </section>
              ) : diagnosing ? (
                <section className="rounded-2xl border border-[#E4E7EC] bg-white p-4 flex items-center gap-3">
                  <Loader2 className="size-4.5 animate-spin text-[#05AC5F]" />
                  <div>
                    <p className="text-xs font-bold text-[#0C0C0C]">Checking dispatch &amp; store ledger...</p>
                    <p className="text-[11px] text-[#667085]">Inspecting active riders, OTP logs, and wallet status</p>
                  </div>
                </section>
              ) : diagnosis ? (
                <section className="rounded-2xl border border-[#E4E7EC] bg-white p-4 space-y-3">
                  <div className="flex items-start gap-2.5">
                    <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg border border-[#DDE5ED] bg-[#ECFDF3] text-[#05AC5F]">
                      <AlertCircle className="size-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-[#0C0C0C]">{diagnosis.headline}</p>
                      <p className="mt-1 text-[11px] leading-relaxed text-[#475467]">
                        {diagnosis.summary}
                      </p>
                    </div>
                  </div>

                  {diagnosis.facts.length > 0 ? (
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-2 rounded-xl border border-[#E4E7EC] bg-[#F8F9FB] p-2.5">
                      {diagnosis.facts.map((f, i) => (
                        <div key={i}>
                          <p className="text-[10px] text-[#667085]">{f.label}</p>
                          <p className="truncate text-[11px] font-bold text-[#0C0C0C]">{f.value}</p>
                        </div>
                      ))}
                    </div>
                  ) : null}

                  {diagnosis.actions.some((a) => a.kind === "self_serve") ? (
                    <div className="flex flex-wrap gap-2">
                      {diagnosis.actions
                        .filter((a) => a.kind === "self_serve")
                        .map((act) => (
                          <button
                            key={act.id}
                            type="button"
                            disabled={Boolean(executingSelfServe)}
                            onClick={() => void handleSelfServeAction(act)}
                            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#DDE5ED] bg-[#ECFDF3] hover:bg-[#D1FADF] px-3.5 text-xs font-bold text-[#048A4C] cursor-pointer disabled:opacity-50"
                          >
                            {executingSelfServe === act.actionKey ? (
                              <Loader2 className="size-3.5 animate-spin" />
                            ) : (
                              <RefreshCw className="size-3.5" />
                            )}
                            <span>{act.label}</span>
                          </button>
                        ))}
                    </div>
                  ) : null}
                </section>
              ) : null}

              {/* Photo Proof & Instant Chat Start */}
              <section className="rounded-2xl border border-[#E4E7EC] bg-white p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-bold text-[#0C0C0C]">
                    3.{" "}
                    {selectedTopic.requiresPhoto || diagnosis?.requiresPhoto
                      ? "Counter / Bag Photo Proof (Required)"
                      : "Attach Photo & Note (Optional)"}
                  </p>
                  {selectedTopic.requiresPhoto || diagnosis?.requiresPhoto ? (
                    <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                      Required
                    </span>
                  ) : null}
                </div>

                <input
                  type="file"
                  ref={issueFileRef}
                  onChange={(e) => handlePhotoUploadSelection(e, "issue")}
                  accept="image/*"
                  multiple
                  className="hidden"
                />

                <div className="flex flex-wrap gap-2">
                  {photos.map((p, idx) => (
                    <div key={idx} className="relative size-16 overflow-hidden rounded-xl border border-[#E4E7EC]">
                      <img src={p} alt="Counter proof" className="size-full object-cover" />
                      <button
                        type="button"
                        onClick={() => setPhotos((prev) => prev.filter((_, i) => i !== idx))}
                        className="absolute right-0.5 top-0.5 rounded-full bg-zinc-900/80 p-0.5 text-white cursor-pointer"
                      >
                        <X className="size-3" />
                      </button>
                    </div>
                  ))}
                  {photos.length < 3 ? (
                    <button
                      type="button"
                      onClick={() => issueFileRef.current?.click()}
                      className="flex size-16 flex-col items-center justify-center rounded-xl border border-dashed border-[#05AC5F] bg-[#ECFDF3]/50 text-[#048A4C] cursor-pointer"
                    >
                      <Camera className="size-4" />
                      <span className="mt-1 text-[10px] font-bold">Add Photo</span>
                    </button>
                  ) : null}
                </div>

                <textarea
                  value={issueNote}
                  onChange={(e) => setIssueNote(e.target.value)}
                  rows={2}
                  placeholder="Share specific details for Partner Operations..."
                  className="w-full rounded-xl border border-[#E4E7EC] bg-[#F8F9FB] p-3 text-xs text-[#0C0C0C] outline-none focus:border-[#05AC5F] focus:bg-white"
                />

                <button
                  type="button"
                  disabled={isCreatingChat}
                  onClick={() => void handleStartLiveChat()}
                  className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] text-xs font-bold text-white cursor-pointer disabled:opacity-50"
                >
                  {isCreatingChat ? (
                    <>
                      <Loader2 className="size-4 animate-spin" />
                      <span>Starting Live Partner Chat...</span>
                    </>
                  ) : (
                    <span>Start Live Chat with Partner Desk →</span>
                  )}
                </button>
              </section>
            </div>
          ) : null}

          {/* TAB 2: Store Operations & Payouts */}
          {activeTab === "store_help" ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {[
                {
                  category: "payout_finance" as TicketCategory,
                  label: "Store Payout & Weekly Settlement",
                  desc: "Check 7-day settlement status, GST/TDS deduction slips, or bank update.",
                  icon: Wallet,
                  priority: "high" as TicketPriority,
                },
                {
                  category: "delivery_captain" as TicketCategory,
                  label: "Delivery Captain & Pickup Escalation",
                  desc: "Report late pickup, handover OTP issues, or fleet coordination.",
                  icon: Bike,
                  priority: "urgent" as TicketPriority,
                },
                {
                  category: "store_operations" as TicketCategory,
                  label: "Packaging Bags & Garment Tags Supply",
                  desc: "Request QuickPress eco bags, QR tags, and counter branding refills.",
                  icon: Shirt,
                  priority: "normal" as TicketPriority,
                },
                {
                  category: "other" as TicketCategory,
                  label: "Menu Pricing, Timings & Account Help",
                  desc: "Update store catalogue pricing, operating hours, or bank KYC.",
                  icon: ShieldCheck,
                  priority: "normal" as TicketPriority,
                },
              ].map((card) => {
                const Icon = card.icon;
                return (
                  <button
                    key={card.label}
                    type="button"
                    onClick={() =>
                      void handleStartLiveChat({
                        category: card.category,
                        categoryLabel: card.label,
                        subject: card.label,
                        description: card.desc,
                        priority: card.priority,
                      })
                    }
                    className="flex items-start gap-3 rounded-2xl border border-[#E4E7EC] bg-white p-4 text-left transition-colors hover:border-[#05AC5F] cursor-pointer"
                  >
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-[#DDE5ED] bg-[#ECFDF3] text-[#05AC5F]">
                      <Icon className="size-4.5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-[#0C0C0C]">{card.label}</p>
                      <p className="mt-1 text-[11px] leading-relaxed text-[#475467]">{card.desc}</p>
                      <span className="mt-2 inline-flex items-center gap-1 text-[11px] font-bold text-[#05AC5F]">
                        <span>Open Live Chat</span>
                        <ChevronRight className="size-3.5" />
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          ) : null}

          {/* TAB 3: Ticket / Conversation History */}
          {activeTab === "tickets" ? (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between px-1">
                <p className="text-xs font-bold uppercase tracking-wider text-[#667085]">
                  Support Conversations
                </p>
                <button
                  type="button"
                  onClick={() => void loadTickets()}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#05AC5F] cursor-pointer"
                >
                  <RefreshCw className={`size-3.5 ${loadingTickets ? "animate-spin" : ""}`} />
                  <span>Refresh</span>
                </button>
              </div>

              {tickets.length === 0 ? (
                <div className="rounded-2xl border border-[#E4E7EC] bg-white p-8 text-center space-y-2">
                  <p className="text-sm font-bold text-[#0C0C0C]">No support chats yet</p>
                  <p className="text-xs text-[#667085]">
                    Select any order in Order Help to start a live chat with Partner Support.
                  </p>
                </div>
              ) : (
                tickets.map((tkt) => {
                  const badge = getTicketStatusStyle(tkt.status);
                  return (
                    <button
                      key={tkt.id}
                      type="button"
                      onClick={() => void openTicketConversation(tkt)}
                      className="flex w-full items-center justify-between gap-3 rounded-2xl border border-[#E4E7EC] bg-white p-4 text-left transition-colors hover:border-[#05AC5F] cursor-pointer"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-bold font-mono text-[#0C0C0C]">
                            #{tkt.ticketNumber || tkt.id}
                          </span>
                          <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${badge.className}`}>
                            {badge.label}
                          </span>
                          {tkt.orderCode ? (
                            <span className="rounded-md border border-[#E4E7EC] bg-[#F8F9FB] px-1.5 py-0.5 text-[10px] font-mono font-semibold text-[#475467]">
                              #{tkt.orderCode}
                            </span>
                          ) : null}
                        </div>
                        <p className="truncate text-xs font-bold text-[#0C0C0C]">{tkt.subject}</p>
                        <p className="text-[11px] text-[#667085]">
                          {tkt.categoryLabel} · {formatLocaleDate ? formatLocaleDate(tkt.createdAt) : tkt.createdAt.slice(0, 10)}
                        </p>
                      </div>
                      <span className="shrink-0 text-xs font-bold text-[#05AC5F]">
                        Open Chat →
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          ) : null}

          {/* TAB 4: FAQs */}
          {activeTab === "faqs" ? (
            <div className="rounded-2xl border border-[#E4E7EC] bg-white p-4 space-y-3">
              <div className="flex h-10 items-center gap-2 rounded-xl border border-[#E4E7EC] bg-[#F8F9FB] px-3">
                <Search className="size-4 text-[#98A2B3]" />
                <input
                  value={faqSearch}
                  onChange={(e) => setFaqSearch(e.target.value)}
                  placeholder="Search partner policies, payouts, OTP handover..."
                  className="w-full bg-transparent text-xs outline-none placeholder:text-[#98A2B3]"
                />
              </div>

              <div className="divide-y divide-[#F1F4F7]">
                {filteredFaqs.map((faq, idx) => {
                  const open = expandedFaq === idx;
                  return (
                    <div key={idx} className="py-3 first:pt-1 last:pb-0">
                      <button
                        type="button"
                        onClick={() => setExpandedFaq(open ? null : idx)}
                        className="flex w-full items-center justify-between gap-2 text-left text-xs font-bold text-[#0C0C0C] cursor-pointer"
                      >
                        <span>{faq.q}</span>
                        <ChevronDown className={`size-4 shrink-0 text-[#98A2B3] transition-transform ${open ? "rotate-180 text-[#05AC5F]" : ""}`} />
                      </button>
                      {open ? <p className="mt-1.5 text-xs leading-relaxed text-[#475467]">{faq.a}</p> : null}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>
      </div>

      <PartnerTutorialCardsModal
        isOpen={showTutorialModal}
        onClose={() => setShowTutorialModal(false)}
        onStartLiveTour={() => {
          setShowTutorialModal(false);
          try {
            window.sessionStorage.setItem(PARTNER_TUTORIAL_LAUNCH_KEY, "spotlight");
          } catch {
            // ignore storage errors
          }
          navigate({ to: partnerRoutes.dashboard });
        }}
      />
    </PartnerLayout>
  );
}

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  Bot,
  Camera,
  ChevronDown,
  ChevronRight,
  Clock,
  FileText,
  Headphones,
  Mail,
  MapPin,
  MessageSquare,
  PackageCheck,
  Phone,
  PhoneCall,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Wallet,
  Zap,
} from "lucide-react";
import { toast } from "sonner";
import {
  CAPTAIN_EMERGENCY_SOS,
  CAPTAIN_HELPLINE_PHONE,
  CAPTAIN_SUPPORT_EMAIL,
  createCaptainSupportTicket,
  fetchCaptainSupport,
  fetchCaptainSupportTickets,
  replyCaptainSupportTicket,
  uploadSupportPhoto,
  type CaptainSupportResponse,
  type CreateTicketPayload,
  type SupportTicket,
  type SupportTicketMessage,
} from "../api/rider/rider-support-api";
import { fetchRiderHistory } from "../api/rider/rider-orders-api";
import { playSuccessChime, triggerHaptic } from "../lib/captain-audio";
import { useLanguage } from "../lib/i18n";
import { RiderBottomNav } from "../components/RiderBottomNav";

interface CaptainHelpScreenProps {
  onBack?: (() => void) | undefined;
  onOpenGuidelines?: (() => void) | undefined;
  initialCategory?: string | undefined;
  initialOrderId?: string | undefined;
  initialTab?: HelpSubTab | undefined;
}

interface ChatMessage {
  id: string;
  sender: "captain" | "support";
  text: string;
  time: string;
  quickAction?: {
    label: string;
    actionType: "prefill_ticket" | "call_helpline" | "open_faq";
    category?: string;
    payloadText?: string;
  };
}

type HelpSubTab = "my-tickets" | "ticket" | "chat" | "faq";

export const CaptainHelpScreen: React.FC<CaptainHelpScreenProps> = ({
  onBack,
  onOpenGuidelines,
  initialCategory,
  initialOrderId,
  initialTab,
}) => {
  const navigate = useNavigate();
  const { t } = useLanguage();
  const [activeTab, setActiveTab] = useState<HelpSubTab>(
    initialTab || (initialOrderId ? "ticket" : "my-tickets")
  );

  // Support Contacts State
  const [supportData, setSupportData] = useState<CaptainSupportResponse>({
    ok: true,
    helplinePhone: CAPTAIN_HELPLINE_PHONE,
    supportEmail: CAPTAIN_SUPPORT_EMAIL,
    whatsappUrl:
      "https://wa.me/919258730561?text=Hello%20QuickPress%20Support,%20I%20am%20a%20Captain%20and%20need%20help",
    emergencySosNumber: CAPTAIN_EMERGENCY_SOS,
    workingHours: "24 Hours · 7 Days a Week (24/7)",
    hubAddress: "Ground Floor, Nagla Baini, Kasganj, Uttar Pradesh 207123",
  });

  const [recentOrders, setRecentOrders] = useState<Array<{ orderId: string; displayId: string; label: string }>>([]);

  // ==========================================
  // LIVE DISPATCH ASSISTANT CHAT STATE
  // ==========================================
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>(() => {
    try {
      if (typeof window !== "undefined") {
        const saved = localStorage.getItem("qp_captain_chat_history");
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) return parsed;
        }
      }
    } catch {}
    return [
      {
        id: "msg-welcome",
        sender: "support",
        text: t(
          "Hello Captain! Welcome to QuickPress 24/7 Live Fleet Support. Tap a quick button below or type a message for any order, store delay, payout, or safety issue."
        ),
        time: t("Just now"),
      },
    ];
  });
  const [inputText, setInputText] = useState("");
  const [isTyping, setIsTyping] = useState(false);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  // ==========================================
  // RAISE TICKET STATE
  // ==========================================
  const [ticketCategory, setTicketCategory] = useState(initialCategory || "trip");
  const [ticketSubject, setTicketSubject] = useState("");
  const [ticketOrderId, setTicketOrderId] = useState(initialOrderId || "");
  const [ticketDescription, setTicketDescription] = useState("");
  const [ticketPriority, setTicketPriority] = useState<"normal" | "urgent" | "emergency">("urgent");
  const [ticketImageName, setTicketImageName] = useState<string | null>(null);
  const [ticketImagePreview, setTicketImagePreview] = useState<string | null>(null);
  const [ticketImageUrl, setTicketImageUrl] = useState<string | null>(null);
  const [submittingTicket, setSubmittingTicket] = useState(false);
  const ticketFileInputRef = useRef<HTMLInputElement | null>(null);

  // ==========================================
  // MY TICKETS + DEDICATED IN-TICKET CHAT STATE
  // ==========================================
  const [ticketsList, setTicketsList] = useState<SupportTicket[]>(() => {
    try {
      if (typeof window !== "undefined") {
        const saved = localStorage.getItem("qp_captain_tickets");
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) return parsed;
          if (parsed && Array.isArray(parsed.items)) return parsed.items;
        }
      }
    } catch {}
    return [];
  });
  const [loadingTickets, setLoadingTickets] = useState(false);
  const [activeChatTicketId, setActiveChatTicketId] = useState<string | null>(null);
  const [ticketFilter, setTicketFilter] = useState<"all" | "open" | "resolved">("all");
  const [replyTextMap, setReplyTextMap] = useState<Record<string, string>>({});
  const [sendingReply, setSendingReply] = useState(false);
  const ticketChatEndRef = useRef<HTMLDivElement | null>(null);

  // ==========================================
  // FAQS STATE
  // ==========================================
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);
  const [faqSearchQuery, setFaqSearchQuery] = useState("");
  const [faqCategoryFilter, setFaqCategoryFilter] = useState<string>("all");

  const loadInitialData = useCallback(async () => {
    fetchCaptainSupport()
      .then((res) => {
        if (res) setSupportData(res);
      })
      .catch(() => {});

    setLoadingTickets(true);
    fetchCaptainSupportTickets()
      .then((res) => {
        if (res && Array.isArray(res.items)) {
          setTicketsList(res.items);
          try {
            localStorage.setItem("qp_captain_tickets", JSON.stringify(res.items));
          } catch {}
        } else if (Array.isArray(res)) {
          setTicketsList(res);
        }
      })
      .catch(() => {})
      .finally(() => setLoadingTickets(false));

    fetchRiderHistory()
      .then((history) => {
        if (Array.isArray(history)) {
          const mapped = history.slice(0, 12).map((h: any) => ({
            orderId: h.id || h.orderId || "",
            displayId: h.code || h.displayId || h.orderNumber || (h.id ? h.id.slice(-6).toUpperCase() : "ORD"),
            label: `#${h.code || h.displayId || "ORD"} · ₹${Number(h.amount || h.captainEarnings || 0).toFixed(0)}`,
          }));
          setRecentOrders(mapped);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadInitialData();
  }, [loadInitialData]);

  useEffect(() => {
    if (initialOrderId) setTicketOrderId(initialOrderId);
    if (initialCategory) setTicketCategory(initialCategory);
    if (initialTab) setActiveTab(initialTab);
  }, [initialOrderId, initialCategory, initialTab]);

  useEffect(() => {
    try {
      localStorage.setItem("qp_captain_chat_history", JSON.stringify(chatMessages));
    } catch {}
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [chatMessages, isTyping]);

  const activeChatTicket = ticketsList.find((tkt) => tkt && tkt.id === activeChatTicketId) || null;

  useEffect(() => {
    if (activeChatTicket) {
      ticketChatEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [activeChatTicket?.messages?.length, activeChatTicketId]);

  const handleSendMessage = (textToSend?: string) => {
    const content = (textToSend || inputText).trim();
    if (!content) return;
    triggerHaptic(20);

    const newMsg: ChatMessage = {
      id: `cap-${Date.now()}`,
      sender: "captain",
      text: content,
      time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    };

    setChatMessages((prev) => [...prev, newMsg]);
    setInputText("");
    setIsTyping(true);

    setTimeout(() => {
      setIsTyping(false);
      triggerHaptic(30);

      let replyText = t(
        "Your enquiry has been forwarded to the Dispatch Desk. For an immediate resolution, raise an official ticket using the button below."
      );
      let quickAction: ChatMessage["quickAction"] = {
        label: t("Raise Support Ticket"),
        actionType: "prefill_ticket",
        category: "trip",
        payloadText: content,
      };

      const lower = content.toLowerCase();
      if (
        lower.includes("customer") &&
        (lower.includes("phone") ||
          lower.includes("call") ||
          lower.includes("reach") ||
          lower.includes("pick") ||
          lower.includes("door"))
      ) {
        replyText = t(
          "Call the customer 2-3 times from the app. If unreachable for 10 minutes, raise a Customer Unreachable ticket with zero penalty. Your rating stays safe."
        );
        quickAction = {
          label: t("Report Unreachable Customer Ticket"),
          actionType: "prefill_ticket",
          category: "customer-issue",
          payloadText: t("Customer is not answering phone at doorstep. Waiting for 10 minutes."),
        };
      } else if (
        lower.includes("store") ||
        lower.includes("closed") ||
        lower.includes("delay") ||
        lower.includes("dukan") ||
        lower.includes("partner")
      ) {
        replyText = t(
          "If garments are not ready or the store is closed, note the store manager's response and raise a ticket for instant dispatch approval."
        );
        quickAction = {
          label: t("Report Store Delay / Issue"),
          actionType: "prefill_ticket",
          category: "store-partner",
          payloadText: t("Store partner is delayed or closed."),
        };
      } else if (
        lower.includes("payout") ||
        lower.includes("rupaye") ||
        lower.includes("wallet") ||
        lower.includes("bank") ||
        lower.includes("payment") ||
        lower.includes("commission")
      ) {
        replyText = t(
          "QuickPress operates on a 0% Commission policy. 100% of trip earnings are credited directly to your wallet and settled daily to your bank."
        );
        quickAction = {
          label: t("Raise Payout & Wallet Ticket"),
          actionType: "prefill_ticket",
          category: "payment",
          payloadText: t("Need to check the status of my trip earnings or daily bank transfer."),
        };
      } else if (
        lower.includes("cancel") ||
        lower.includes("penalty") ||
        lower.includes("cancellation") ||
        lower.includes("emergency")
      ) {
        replyText = t(
          "Cancellation penalty is ZERO for genuine vehicle breakdowns or medical emergencies. Lodge a ticket with emergency priority immediately."
        );
        quickAction = {
          label: t("Emergency Trip Cancellation"),
          actionType: "prefill_ticket",
          category: "trip",
          payloadText: t("Emergency cancellation request due to urgent issue."),
        };
      }

      const botReply: ChatMessage = {
        id: `bot-${Date.now()}`,
        sender: "support",
        text: replyText,
        time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        quickAction,
      };

      setChatMessages((prev) => [...prev, botReply]);
    }, 600);
  };

  const quickProblems = [
    { label: t("Customer not answering"), query: t("Customer is not answering the phone, what should I do?") },
    { label: t("Store partner delay"), query: t("Clothes are not ready at partner store and there is a delay.") },
    { label: t("Payout / Bank query"), query: t("I need an update on my trip earnings and bank settlement.") },
    { label: t("Wrong delivery location"), query: t("Customer delivery location appears wrong on the map.") },
    { label: t("Urgent cancellation"), query: t("It is an emergency, I need help cancelling this trip without penalty.") },
    { label: t("Damaged / Wrong item"), query: t("There is a garment count mismatch or damaged package.") },
  ];

  const handleTicketPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      toast.error(t("Photo size must be less than 5MB"));
      return;
    }

    setTicketImageName(file.name);
    const reader = new FileReader();
    reader.onload = async () => {
      const base64 = reader.result as string;
      setTicketImagePreview(base64);

      try {
        const uploadRes = await uploadSupportPhoto(base64);
        if (uploadRes?.url) {
          setTicketImageUrl(uploadRes.url);
          toast.success(t("Photo attached successfully ✓"));
        }
      } catch {
        setTicketImageUrl(base64);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSubmitTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ticketSubject.trim()) {
      toast.error(t("Please enter a short subject"));
      return;
    }
    if (!ticketDescription.trim()) {
      toast.error(t("Please enter detailed issue description"));
      return;
    }

    setSubmittingTicket(true);
    triggerHaptic(30);

    const payload: CreateTicketPayload = {
      category: ticketCategory,
      subject: ticketSubject.trim(),
      description: ticketDescription.trim(),
      priority: ticketPriority as any,
      orderId: ticketOrderId || null,
      attachmentName: ticketImageName || null,
    };

    try {
      const created = await createCaptainSupportTicket(payload);
      playSuccessChime();
      triggerHaptic(50);
      toast.success(t("Ticket #{number} Created Successfully!", { number: created.ticketNumber || "NEW" }));

      setTicketsList((prev) => {
        const next = [created, ...prev];
        try {
          localStorage.setItem("qp_captain_tickets", JSON.stringify(next));
        } catch {}
        return next;
      });

      setTicketSubject("");
      setTicketDescription("");
      setTicketOrderId("");
      setTicketImageName(null);
      setTicketImagePreview(null);
      setTicketImageUrl(null);

      // Jump straight into Dedicated Ticket Chat Thread!
      setActiveTab("my-tickets");
      setActiveChatTicketId(created.id);
    } catch {
      const fallbackId = `tkt-${Date.now()}`;
      const fallbackTicket: SupportTicket = {
        id: fallbackId,
        ticketNumber: `TKT-${Math.floor(10000 + Math.random() * 90000)}`,
        category: ticketCategory,
        categoryLabel: ticketCategory.toUpperCase(),
        subject: ticketSubject.trim(),
        description: ticketDescription.trim(),
        priority: ticketPriority as any,
        status: "open",
        orderId: ticketOrderId || null,
        attachmentName: ticketImageName || null,
        attachmentUrl: ticketImageUrl || null,
        createdAt: new Date().toISOString(),
        messages: [
          {
            id: `msg-${Date.now()}`,
            ticketId: fallbackId,
            author: "rider",
            authorName: "Captain",
            body: ticketDescription.trim(),
            createdAt: new Date().toISOString(),
          },
        ],
      };

      setTicketsList((prev) => {
        const next = [fallbackTicket, ...prev];
        try {
          localStorage.setItem("qp_captain_tickets", JSON.stringify(next));
        } catch {}
        return next;
      });

      playSuccessChime();
      toast.success(t("Ticket #{number} Logged (Offline Mode)", { number: fallbackTicket.ticketNumber }));
      setTicketSubject("");
      setTicketDescription("");
      setActiveTab("my-tickets");
      setActiveChatTicketId(fallbackTicket.id);
    } finally {
      setSubmittingTicket(false);
    }
  };

  const handleSendTicketReply = async (ticketId: string, overrideText?: string) => {
    const text = (overrideText ?? replyTextMap[ticketId] ?? "").trim();
    if (!text) return;

    setSendingReply(true);
    triggerHaptic(25);

    try {
      const updated = await replyCaptainSupportTicket(ticketId, { body: text });
      toast.success(t("Reply sent to Fleet Support ✓"));

      setTicketsList((prev) => prev.map((tkt) => (tkt.id === ticketId ? updated : tkt)));
      setReplyTextMap((prev) => ({ ...prev, [ticketId]: "" }));
    } catch {
      const newMsg: SupportTicketMessage = {
        id: `msg-${Date.now()}`,
        ticketId,
        author: "rider",
        authorName: "Captain",
        body: text,
        createdAt: new Date().toISOString(),
      };

      setTicketsList((prev) =>
        prev.map((tkt) =>
          tkt.id === ticketId
            ? { ...tkt, status: "open", messages: [...(tkt.messages || []), newMsg] }
            : tkt
        )
      );
      setReplyTextMap((prev) => ({ ...prev, [ticketId]: "" }));
      toast.success(t("Reply logged ✓"));
    } finally {
      setSendingReply(false);
    }
  };

  const captainFaqs = [
    {
      category: "orders",
      q: t("What should I do if the customer is not answering the call?"),
      a: t("Call the customer 2 to 3 times from the app. If there is no response for 10 minutes, mark 'Customer Unreachable' in the app and inform the Dispatch team via Live Chat or Ticket. You will receive full fee for return orders and your rating stays safe."),
    },
    {
      category: "payout",
      q: t("How does the Zero Commission policy work?"),
      a: t("The QuickPress Captain network operates at 0% Commission. 100% of delivery fares and every tip given by customers go straight to your wallet without any deductions."),
    },
    {
      category: "store",
      q: t("When do I get the 75% payout after dropping clothes at the store?"),
      a: t("When you pick up from the customer and safely hand over the clothes at the store, you can choose 'Leave Trip at Store'. The 75% net pickup payout is immediately added to your wallet."),
    },
    {
      category: "payout",
      q: t("When does bank account settlement happen?"),
      a: t("Your wallet balance is automatically transferred daily to your verified bank account. Minimum balance limit is zero and transfers are instant."),
    },
    {
      category: "orders",
      q: t("What is the role of Customer Pickup OTP and Delivery OTP?"),
      a: t("Take the 6-digit Pickup OTP from the customer at pickup to verify clothes collection. Entering the Delivery OTP at doorstep delivery completes the order and unlocks instant payout."),
    },
    {
      category: "safety",
      q: t("How do I get Emergency SOS and Roadside Help?"),
      a: t("In case of any emergency or accident, press the top SOS button to call 112 National Emergency directly. Also alert the Dispatch desk to request ambulance or towing assistance."),
    },
    {
      category: "store",
      q: t("What if the Partner Store refuses to hand over clothes?"),
      a: t("Wait at the store and immediately raise a Ticket under the 'Store Partner' category. A Dispatch Executive will speak to the store manager and get the order released within 5 minutes."),
    },
  ];

  const filteredFaqs = captainFaqs.filter((faq) => {
    const matchesCat = faqCategoryFilter === "all" || faq.category === faqCategoryFilter;
    const matchesQuery =
      !faqSearchQuery ||
      faq.q.toLowerCase().includes(faqSearchQuery.toLowerCase()) ||
      faq.a.toLowerCase().includes(faqSearchQuery.toLowerCase());
    return matchesCat && matchesQuery;
  });

  const safeTicketsList = Array.isArray(ticketsList) ? ticketsList : [];

  const filteredTickets = safeTicketsList.filter((tkt) => {
    if (!tkt) return false;
    if (ticketFilter === "open") {
      return tkt.status === "open" || tkt.status === "in-progress" || tkt.status === "awaiting-customer";
    }
    if (ticketFilter === "resolved") {
      return tkt.status === "resolved" || tkt.status === "closed";
    }
    return true;
  });

  // =========================================================================
  // DEDICATED FULL-SCREEN IN-TICKET LIVE SUPPORT CHAT VIEW
  // =========================================================================
  if (activeChatTicket) {
    const isResolved = activeChatTicket.status === "resolved" || activeChatTicket.status === "closed";
    const draft = replyTextMap[activeChatTicket.id] || "";
    const msgs = activeChatTicket.messages || [];

    return (
      <div className="relative flex flex-col w-full h-[100dvh] max-w-md mx-auto bg-[#F8F9FA] text-zinc-900 select-none overflow-hidden font-sans">
        <header
          className="sticky top-0 z-30 bg-white border-b border-zinc-200/70 px-4 pb-3 flex items-center justify-between gap-2 shrink-0"
          style={{ paddingTop: "max(calc(env(safe-area-inset-top, 0px) + 12px), 48px)" }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => {
                triggerHaptic(15);
                setActiveChatTicketId(null);
              }}
              className="w-8 h-8 -ml-1 rounded-xl hover:bg-zinc-100 text-zinc-900 flex items-center justify-center active:scale-95 transition-all cursor-pointer shrink-0"
              aria-label={t("Back")}
            >
              <ArrowLeft className="size-5 stroke-[2.2]" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h2 className="font-mono text-sm font-extrabold text-zinc-950 truncate">
                  {activeChatTicket.ticketNumber}
                </h2>
                {activeChatTicket.orderId && (
                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#E8F0FE] text-blue-900 shrink-0">
                    {activeChatTicket.orderId}
                  </span>
                )}
              </div>
              <p className="text-[11px] font-semibold text-zinc-500 truncate">
                {activeChatTicket.subject}
              </p>
            </div>
          </div>

          <span
            className={`px-2.5 py-1 rounded-full border text-[10px] font-extrabold uppercase shrink-0 ${
              isResolved
                ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                : "bg-amber-50 text-amber-800 border-amber-200"
            }`}
          >
            {t(activeChatTicket.status)}
          </span>
        </header>

        {/* Conversation Thread Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {/* Issue Statement Summary Card */}
          <div className="bg-white rounded-2xl border border-zinc-200/80 p-3.5 space-y-1.5 shadow-2xs">
            <div className="flex items-center justify-between text-[10px] font-extrabold text-zinc-400 uppercase tracking-wider">
              <span>{t("Issue Statement")}</span>
              <span>
                {activeChatTicket.createdAt
                  ? new Date(activeChatTicket.createdAt).toLocaleDateString("en-IN", {
                      day: "numeric",
                      month: "short",
                    })
                  : ""}
              </span>
            </div>
            <p className="text-xs font-medium text-zinc-800 leading-relaxed break-words">
              {activeChatTicket.description}
            </p>
            {activeChatTicket.attachmentUrl && (
              <div className="pt-2">
                <img
                  src={activeChatTicket.attachmentUrl}
                  alt={t("Attachment")}
                  className="size-20 rounded-xl object-cover border border-zinc-200"
                />
              </div>
            )}
          </div>

          {/* Real 2-Way Messages */}
          {msgs.map((m) => {
            const isCaptainMsg = m.author === "rider" || m.author === "customer";
            if (isCaptainMsg) {
              return (
                <div key={m.id} className="flex justify-end">
                  <div className="max-w-[82%] bg-zinc-950 text-white rounded-2xl rounded-br-xs px-3.5 py-2.5 space-y-1 shadow-2xs">
                    <p className="text-xs leading-relaxed break-words">{m.body}</p>
                    <p className="font-mono text-[10px] text-zinc-400 text-right tabular-nums">
                      {new Date(m.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                    </p>
                  </div>
                </div>
              );
            }
            return (
              <div key={m.id} className="flex justify-start items-end gap-2">
                <div className="size-6 rounded-full bg-[#FFC107] text-zinc-950 text-[10px] font-extrabold flex items-center justify-center shrink-0">
                  QP
                </div>
                <div className="max-w-[82%] bg-white border border-zinc-200/80 text-zinc-900 rounded-2xl rounded-bl-xs px-3.5 py-2.5 space-y-1 shadow-2xs">
                  <p className="text-[10px] font-extrabold text-blue-700">
                    {m.authorName || t("Fleet Support")}
                  </p>
                  <p className="text-xs leading-relaxed break-words">{m.body}</p>
                  <p className="font-mono text-[10px] text-zinc-400 tabular-nums">
                    {new Date(m.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                  </p>
                </div>
              </div>
            );
          })}
          <div ref={ticketChatEndRef} />
        </div>

        {/* Bottom Reply Composer */}
        {!isResolved && (
          <div
            className="bg-white border-t border-zinc-200/80 p-3 space-y-2 shrink-0"
            style={{ paddingBottom: "max(env(safe-area-inset-bottom, 0px) + 12px, 16px)" }}
          >
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar text-[11px] font-bold">
              <button
                type="button"
                onClick={() => handleSendTicketReply(activeChatTicket.id, t("Please check status and update."))}
                className="px-2.5 py-1 rounded-full bg-zinc-100 hover:bg-zinc-200 text-zinc-800 shrink-0 cursor-pointer"
              >
                {t("Check status update")}
              </button>
              <button
                type="button"
                onClick={() => handleSendTicketReply(activeChatTicket.id, t("Please call me back regarding this ticket."))}
                className="px-2.5 py-1 rounded-full bg-zinc-100 hover:bg-zinc-200 text-zinc-800 shrink-0 cursor-pointer"
              >
                {t("Call me back")}
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSendTicketReply(activeChatTicket.id);
              }}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                value={draft}
                onChange={(e) =>
                  setReplyTextMap((prev) => ({ ...prev, [activeChatTicket.id]: e.target.value }))
                }
                placeholder={t("Type a response to support...")}
                className="flex-1 h-10 px-3.5 rounded-xl bg-[#F8F9FA] border border-zinc-200 text-xs text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-950 font-medium"
              />
              <button
                type="submit"
                disabled={sendingReply || !draft.trim()}
                className="h-10 px-4 rounded-xl bg-zinc-950 hover:bg-zinc-800 disabled:opacity-40 text-white font-extrabold text-xs active:scale-95 transition-all cursor-pointer shrink-0"
              >
                {t("Send")}
              </button>
            </form>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="relative flex flex-col w-full h-[100dvh] max-w-md mx-auto bg-[#F8F9FA] shadow-xl overflow-hidden text-zinc-900 select-none font-sans">
      {/* 1. CLEAN HEADER WITH ALWAYS-VISIBLE SOS PILL */}
      <header
        className="sticky top-0 z-30 bg-white border-b border-zinc-200/70 shadow-2xs shrink-0 select-none"
        style={{ paddingTop: "max(calc(env(safe-area-inset-top, 0px) + 12px), 48px)" }}
      >
        <div className="flex items-center justify-between px-4 pb-2.5">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                triggerHaptic(20);
                if (onBack) onBack();
                else if (window.history.length > 1) window.history.back();
                else navigate({ to: "/dashboard" });
              }}
              className="w-8 h-8 -ml-1 text-zinc-900 hover:bg-zinc-100 rounded-xl flex items-center justify-center active:scale-95 transition-all cursor-pointer"
              aria-label={t("common.back", "Back")}
            >
              <ArrowLeft className="size-5 text-zinc-950 stroke-[2.2]" />
            </button>
            <div>
              <h1 className="text-lg font-extrabold tracking-tight text-zinc-950">
                {t("Help & Tickets")}
              </h1>
              <p className="text-[11px] font-semibold text-zinc-500">
                {t("Captain Dispatch Helpdesk · Instant SLA")}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <a
              href={`tel:${supportData.emergencySosNumber}`}
              onClick={(e) => {
                triggerHaptic(40);
                if (!window.confirm(t("Call 112 National Police & Medical Emergency SOS?"))) {
                  e.preventDefault();
                }
              }}
              className="px-3 py-1.5 rounded-full bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold active:scale-95 transition-all"
            >
              {t("SOS Helpline")}
            </a>

            <button
              type="button"
              onClick={() => {
                triggerHaptic(20);
                loadInitialData();
                toast.success(t("Support desk synced ✓"));
              }}
              disabled={loadingTickets}
              className="p-2 text-zinc-900 hover:bg-zinc-100 rounded-xl active:scale-95 transition-all cursor-pointer"
              title={t("Refresh Tickets")}
              aria-label={t("Refresh Tickets")}
            >
              <RefreshCw className={`size-4 ${loadingTickets ? "animate-spin text-emerald-600" : ""}`} />
            </button>
          </div>
        </div>

        {/* 4 Crisp Pill Sub-Tabs */}
        <div className="px-4 pb-2.5 grid grid-cols-4 gap-1 text-[11px] font-extrabold">
          {[
            { id: "my-tickets", label: `${t("My Tickets")} (${safeTicketsList.length})` },
            { id: "ticket", label: t("Raise Ticket") },
            { id: "chat", label: t("Live Chat") },
            { id: "faq", label: t("FAQs") },
          ].map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  triggerHaptic(15);
                  setActiveTab(tab.id as HelpSubTab);
                }}
                className={`py-2 px-1 rounded-xl truncate transition-all cursor-pointer ${
                  active ? "bg-zinc-950 text-white" : "bg-zinc-100 text-zinc-600 hover:text-zinc-900"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </header>

      {/* 2. SCROLLABLE BODY */}
      <div
        className="flex-1 overflow-y-auto space-y-3.5 p-4 bg-[#F8F9FA]"
        style={{ paddingBottom: "max(env(safe-area-inset-bottom, 0px) + 84px, 100px)" }}
      >
        {/* COMPACT 24/7 CALL & WHATSAPP HELPLINE CARD */}
        <div className="bg-white rounded-2xl border border-zinc-200/80 p-3.5 space-y-3 shadow-2xs">
          <div className="flex items-center justify-between">
            <div>
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-700">
                {t("Official Captain Helpline")}
              </span>
              <p className="font-mono text-base font-extrabold text-zinc-950 mt-0.5 tabular-nums">
                {supportData.helplinePhone}
              </p>
            </div>
            <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-extrabold">
              {t("24/7 Live")}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <a
              href={`tel:${supportData.helplinePhone.replace(/\s+/g, "")}`}
              onClick={() => triggerHaptic(30)}
              className="h-10 rounded-xl bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-extrabold flex items-center justify-center gap-1.5"
            >
              <PhoneCall className="size-3.5" />
              <span>{t("Call Helpline")}</span>
            </a>

            <a
              href={supportData.whatsappUrl}
              target="_blank"
              rel="noreferrer"
              className="h-10 rounded-xl border border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-900 text-xs font-extrabold flex items-center justify-center gap-1.5"
            >
              <MessageSquare className="size-3.5 text-emerald-600" />
              <span>{t("WhatsApp Chat")}</span>
            </a>
          </div>
        </div>

        {/* ========================================================
            TAB 1: MY TICKETS LIST (Opens full Ticket Chat)
        ======================================================== */}
        {activeTab === "my-tickets" && (
          <div className="space-y-3">
            <div className="flex items-center gap-1.5 bg-white p-1 rounded-2xl border border-zinc-200/80 shadow-2xs">
              {[
                { id: "all", label: t("All Tickets") },
                { id: "open", label: t("Active / Open") },
                { id: "resolved", label: t("Resolved") },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => {
                    triggerHaptic(15);
                    setTicketFilter(f.id as any);
                  }}
                  className={`flex-1 py-1.5 rounded-xl text-xs font-extrabold transition-all cursor-pointer ${
                    ticketFilter === f.id ? "bg-zinc-950 text-white" : "text-zinc-600 hover:text-zinc-900"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            {filteredTickets.length === 0 ? (
              <div className="bg-white rounded-2xl border border-zinc-200/80 shadow-2xs p-8 flex flex-col items-center text-center space-y-2.5">
                <div className="size-12 rounded-2xl bg-zinc-100 text-zinc-400 flex items-center justify-center">
                  <FileText className="size-6" />
                </div>
                <p className="text-sm font-extrabold text-zinc-900">{t("No Tickets Found")}</p>
                <p className="text-xs text-zinc-500 max-w-xs">
                  {t("You haven't raised any support tickets yet. Report any issue from the Raise Ticket tab.")}
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {filteredTickets.map((tkt) => {
                  const isResolved = tkt.status === "resolved" || tkt.status === "closed";
                  const lastMsg =
                    tkt.messages && tkt.messages.length > 0
                      ? tkt.messages[tkt.messages.length - 1]?.body || tkt.description
                      : tkt.description;

                  return (
                    <button
                      key={tkt.id}
                      type="button"
                      onClick={() => {
                        triggerHaptic(15);
                        setActiveChatTicketId(tkt.id);
                      }}
                      className="w-full text-left bg-white rounded-2xl border border-zinc-200/80 shadow-2xs p-3.5 space-y-2 hover:bg-zinc-50 active:scale-99 transition-all cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="font-mono text-xs font-extrabold text-zinc-950">
                            {tkt.ticketNumber}
                          </span>
                          {tkt.orderId && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-[#E8F0FE] text-blue-900 truncate">
                              {tkt.orderId}
                            </span>
                          )}
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase border shrink-0 ${
                            isResolved
                              ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                              : (tkt.priority as string) === "emergency"
                              ? "bg-rose-50 text-rose-700 border-rose-200"
                              : "bg-amber-50 text-amber-800 border-amber-200"
                          }`}
                        >
                          {t(tkt.status)}
                        </span>
                      </div>

                      <h4 className="text-xs font-extrabold text-zinc-950 leading-snug">{tkt.subject}</h4>

                      <div className="flex items-center justify-between text-[11px] text-zinc-500 pt-1.5 border-t border-zinc-100">
                        <span className="truncate pr-2">{lastMsg}</span>
                        <span className="text-blue-700 font-extrabold shrink-0">{t("Open Chat →")}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                triggerHaptic(15);
                setActiveTab("ticket");
              }}
              className="w-full h-11 rounded-2xl bg-[#FFC107] hover:bg-[#FBBF24] text-zinc-950 font-extrabold text-xs active:scale-98 transition-all cursor-pointer"
            >
              {t("+ Raise New Support Ticket")}
            </button>
          </div>
        )}

        {/* ========================================================
            TAB 2: RAISE TICKET ENGINE
        ======================================================== */}
        {activeTab === "ticket" && (
          <form onSubmit={handleSubmitTicket} className="space-y-3">
            <div className="bg-white rounded-2xl border border-zinc-200/80 p-3.5 space-y-2.5 shadow-2xs">
              <label className="text-xs font-extrabold text-zinc-950 block">
                {t("Select Issue Category")}
              </label>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { id: "trip", label: t("Live Order Issue"), icon: PackageCheck },
                  { id: "store-partner", label: t("Store Partner Delay"), icon: Clock },
                  { id: "payment", label: t("Payout / Wallet"), icon: Wallet },
                  { id: "customer-issue", label: t("Customer Unreachable"), icon: Phone },
                  { id: "vehicle-kyc", label: t("Vehicle / Documents"), icon: ShieldCheck },
                  { id: "app-glitch", label: t("App Glitch / GPS"), icon: Zap },
                ].map((cat) => {
                  const Icon = cat.icon;
                  const selected = ticketCategory === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => {
                        triggerHaptic(15);
                        setTicketCategory(cat.id);
                      }}
                      className={`flex items-center gap-2 p-2.5 rounded-xl border text-left cursor-pointer transition-all ${
                        selected
                          ? "bg-zinc-950 border-zinc-950 text-white font-extrabold"
                          : "bg-white border-zinc-200 text-zinc-700 hover:bg-zinc-50 font-bold"
                      }`}
                    >
                      <Icon className={`size-3.5 shrink-0 ${selected ? "text-[#FFC107]" : "text-zinc-400"}`} />
                      <span className="text-[11px] truncate">{cat.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-zinc-200/80 p-3.5 space-y-3 shadow-2xs text-xs">
              <div className="space-y-1.5">
                <label className="font-extrabold text-zinc-950 block">{t("Priority Level")}</label>
                <div className="grid grid-cols-3 gap-2 text-center">
                  {[
                    { id: "normal", label: t("Normal") },
                    { id: "urgent", label: t("Urgent") },
                    { id: "emergency", label: t("Emergency") },
                  ].map((pri) => {
                    const isSelected = ticketPriority === pri.id;
                    return (
                      <button
                        key={pri.id}
                        type="button"
                        onClick={() => {
                          triggerHaptic(15);
                          setTicketPriority(pri.id as any);
                        }}
                        className={`py-2 rounded-xl border text-[11px] font-extrabold cursor-pointer transition-all ${
                          isSelected
                            ? pri.id === "emergency"
                              ? "bg-rose-600 border-rose-600 text-white"
                              : "bg-zinc-950 border-zinc-950 text-white"
                            : "bg-[#F8F9FA] border-zinc-200 text-zinc-600"
                        }`}
                      >
                        {pri.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="font-extrabold text-zinc-950 block">{t("Related Order (Optional)")}</label>
                <select
                  value={ticketOrderId}
                  onChange={(e) => setTicketOrderId(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-[#F8F9FA] border border-zinc-200 text-xs text-zinc-900 font-bold focus:outline-none"
                >
                  <option value="">{t("General Issue (Not Order Specific)")}</option>
                  {initialOrderId &&
                    !recentOrders.some((o) => o.displayId === initialOrderId) && (
                      <option value={initialOrderId}>#{initialOrderId}</option>
                    )}
                  {recentOrders.map((ord) => (
                    <option key={ord.orderId} value={ord.displayId}>
                      {ord.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="font-extrabold text-zinc-950">{t("Subject")}</label>
                  <span className="text-[10px] text-zinc-400">{ticketSubject.length}/120</span>
                </div>
                <input
                  type="text"
                  maxLength={120}
                  value={ticketSubject}
                  onChange={(e) => setTicketSubject(e.target.value)}
                  placeholder={t("e.g. Store manager not ready with clothes")}
                  className="w-full h-10 px-3 rounded-xl bg-[#F8F9FA] border border-zinc-200 text-xs text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-950 font-medium"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="font-extrabold text-zinc-950">{t("Detailed Description")}</label>
                  <span className="text-[10px] text-zinc-400">{ticketDescription.length}/2000</span>
                </div>
                <textarea
                  rows={3}
                  maxLength={2000}
                  value={ticketDescription}
                  onChange={(e) => setTicketDescription(e.target.value)}
                  placeholder={t("Explain exactly what happened, location, time, customer/store response...")}
                  className="w-full p-3 rounded-xl bg-[#F8F9FA] border border-zinc-200 text-xs text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-950 font-medium resize-none"
                />
              </div>

              <div className="space-y-1.5">
                <label className="font-extrabold text-zinc-950 block">{t("Attach Photo Proof (Optional)")}</label>
                <input
                  type="file"
                  accept="image/*"
                  ref={ticketFileInputRef}
                  onChange={handleTicketPhotoUpload}
                  className="hidden"
                />

                {ticketImagePreview ? (
                  <div className="rounded-xl border border-zinc-200 bg-[#F8F9FA] p-2 flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <img
                        src={ticketImagePreview}
                        alt={t("Preview")}
                        className="size-11 rounded-lg object-cover border border-zinc-200"
                      />
                      <div className="min-w-0">
                        <p className="text-[11px] font-extrabold text-zinc-950 truncate max-w-[170px]">
                          {ticketImageName}
                        </p>
                        <span className="text-[10px] text-emerald-700 font-bold">{t("Ready to upload ✓")}</span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setTicketImagePreview(null);
                        setTicketImageName(null);
                        setTicketImageUrl(null);
                      }}
                      aria-label={t("Remove attachment")}
                      className="p-1.5 text-zinc-500 hover:text-rose-600 rounded-lg cursor-pointer"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => ticketFileInputRef.current?.click()}
                    className="w-full h-11 px-4 border border-dashed border-zinc-300 hover:border-zinc-400 rounded-xl bg-[#F8F9FA] flex items-center justify-center gap-2 text-zinc-600 cursor-pointer"
                  >
                    <Camera className="size-4 text-zinc-500" />
                    <span className="text-xs font-bold">{t("Take Photo or Upload Image")}</span>
                  </button>
                )}
              </div>
            </div>

            <button
              type="submit"
              disabled={submittingTicket || !ticketSubject.trim() || !ticketDescription.trim()}
              className="w-full h-12 rounded-2xl bg-[#FFC107] hover:bg-[#FBBF24] disabled:opacity-40 text-zinc-950 font-extrabold text-sm active:scale-98 transition-all cursor-pointer flex items-center justify-center gap-2"
            >
              {submittingTicket ? (
                <RefreshCw className="size-4 animate-spin" />
              ) : (
                <Send className="size-4" />
              )}
              <span>{submittingTicket ? t("Submitting Ticket...") : t("Submit Support Ticket")}</span>
            </button>
          </form>
        )}

        {/* ========================================================
            TAB 3: LIVE FLEET ASSISTANT CHAT
        ======================================================== */}
        {activeTab === "chat" && (
          <div className="bg-white rounded-2xl border border-zinc-200/80 shadow-2xs overflow-hidden flex flex-col h-[500px]">
            <div className="p-3.5 bg-[#F8F9FA] border-b border-zinc-100 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="size-8 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center">
                  <Bot className="size-4" />
                </div>
                <div>
                  <h3 className="text-xs font-extrabold text-zinc-950">{t("Fleet AI & Dispatch Assistant")}</h3>
                  <p className="text-[10px] text-emerald-700 font-bold">{t("Online · Instant Answers")}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(15);
                  setChatMessages([
                    {
                      id: "msg-welcome-new",
                      sender: "support",
                      text: t("Chat cleared. Feel free to ask a new question!"),
                      time: t("Just now"),
                    },
                  ]);
                  toast.info(t("Chat history cleared"));
                }}
                className="text-[10px] font-bold text-zinc-500 hover:text-rose-600 px-2 py-1 rounded-lg hover:bg-zinc-100 cursor-pointer"
              >
                {t("Clear Chat")}
              </button>
            </div>

            <div className="p-2.5 bg-[#F8F9FA] border-b border-zinc-100 overflow-x-auto no-scrollbar flex items-center gap-1.5 shrink-0">
              {quickProblems.map((prob, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => handleSendMessage(prob.query)}
                  className="px-2.5 py-1 text-[11px] font-bold bg-white hover:bg-zinc-100 border border-zinc-200 rounded-full text-zinc-800 shrink-0 cursor-pointer"
                >
                  {prob.label}
                </button>
              ))}
            </div>

            <div className="flex-1 overflow-y-auto p-3.5 space-y-3 bg-[#F8F9FA]/50">
              {chatMessages.map((msg) => {
                const isCaptain = msg.sender === "captain";
                return (
                  <div key={msg.id} className={`flex flex-col ${isCaptain ? "items-end" : "items-start"}`}>
                    <div
                      className={`max-w-[85%] p-3 rounded-2xl text-xs font-medium leading-relaxed ${
                        isCaptain
                          ? "bg-zinc-950 text-white rounded-tr-xs"
                          : "bg-white text-zinc-900 border border-zinc-200 rounded-tl-xs"
                      }`}
                    >
                      <p className="break-words">{msg.text}</p>

                      {msg.quickAction && (
                        <div className="mt-2.5 pt-2 border-t border-zinc-100">
                          <button
                            type="button"
                            onClick={() => {
                              triggerHaptic(20);
                              if (msg.quickAction?.actionType === "prefill_ticket") {
                                setTicketCategory(msg.quickAction.category || "trip");
                                setTicketSubject(msg.quickAction.label);
                                setTicketDescription(msg.quickAction.payloadText || "");
                                setActiveTab("ticket");
                              }
                            }}
                            className="w-full py-1.5 px-2.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 font-extrabold text-[11px] flex items-center justify-between cursor-pointer"
                          >
                            <span>{msg.quickAction.label}</span>
                            <ChevronRight className="size-3 text-amber-700" />
                          </button>
                        </div>
                      )}
                    </div>
                    <span className="text-[9px] text-zinc-400 font-bold mt-1 px-1">{msg.time}</span>
                  </div>
                );
              })}

              {isTyping && (
                <div className="flex items-center gap-1.5 bg-white border border-zinc-200 px-3 py-2 rounded-2xl rounded-tl-xs w-20">
                  <span className="size-1.5 rounded-full bg-zinc-400 animate-bounce" />
                  <span className="size-1.5 rounded-full bg-zinc-400 animate-bounce [animation-delay:0.2s]" />
                  <span className="size-1.5 rounded-full bg-zinc-400 animate-bounce [animation-delay:0.4s]" />
                </div>
              )}
              <div ref={chatEndRef} />
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSendMessage();
              }}
              className="p-3 bg-white border-t border-zinc-100 flex items-center gap-2"
            >
              <input
                type="text"
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                placeholder={t("Type your question or issue...")}
                aria-label={t("Type your question or issue...")}
                className="flex-1 h-10 px-3.5 rounded-xl bg-[#F8F9FA] border border-zinc-200 text-xs text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-950 font-medium"
              />
              <button
                type="submit"
                disabled={!inputText.trim()}
                aria-label={t("Send")}
                className="size-10 rounded-xl bg-[#FFC107] hover:bg-[#FBBF24] disabled:opacity-40 text-zinc-950 flex items-center justify-center active:scale-95 transition-all cursor-pointer shrink-0"
              >
                <Send className="size-4" />
              </button>
            </form>
          </div>
        )}

        {/* ========================================================
            TAB 4: FAQS & SOP KNOWLEDGE BASE
        ======================================================== */}
        {activeTab === "faq" && (
          <div className="space-y-3">
            <div className="relative">
              <Search className="size-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={faqSearchQuery}
                onChange={(e) => setFaqSearchQuery(e.target.value)}
                placeholder={t("Search captain FAQs, policies, OTP rules...")}
                aria-label={t("Search captain FAQs, policies, OTP rules...")}
                className="w-full pl-9 pr-3.5 h-10 rounded-2xl bg-white border border-zinc-200/80 text-xs text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-950 font-medium"
              />
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
              {[
                { id: "all", label: t("All Topics") },
                { id: "orders", label: t("Orders & OTP") },
                { id: "payout", label: t("Earnings & Payout") },
                { id: "store", label: t("Store Rules") },
                { id: "safety", label: t("Safety & SOS") },
              ].map((fc) => (
                <button
                  key={fc.id}
                  type="button"
                  onClick={() => {
                    triggerHaptic(15);
                    setFaqCategoryFilter(fc.id);
                  }}
                  className={`px-3 py-1.5 rounded-full text-xs font-bold shrink-0 cursor-pointer ${
                    faqCategoryFilter === fc.id
                      ? "bg-zinc-950 text-white"
                      : "bg-white border border-zinc-200 text-zinc-600"
                  }`}
                >
                  {fc.label}
                </button>
              ))}
            </div>

            <div className="bg-white rounded-2xl border border-zinc-200/80 shadow-2xs divide-y divide-zinc-100 overflow-hidden">
              {filteredFaqs.length === 0 ? (
                <div className="p-8 text-center text-zinc-400 text-xs font-bold">
                  {t('No matching answers found for "{query}"', { query: faqSearchQuery })}
                </div>
              ) : (
                filteredFaqs.map((item, idx) => {
                  const isOpen = openFaqIndex === idx;
                  return (
                    <div key={idx}>
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic(15);
                          setOpenFaqIndex(isOpen ? null : idx);
                        }}
                        className="w-full p-4 flex items-center justify-between text-left gap-3 hover:bg-zinc-50 cursor-pointer"
                      >
                        <h4 className="text-xs font-extrabold text-zinc-900 leading-snug">{item.q}</h4>
                        <ChevronDown
                          className={`size-4 text-zinc-400 shrink-0 transition-transform ${
                            isOpen ? "rotate-180 text-zinc-950" : ""
                          }`}
                        />
                      </button>

                      {isOpen && (
                        <div className="px-4 pb-4 pt-1 text-xs text-zinc-600 leading-relaxed font-medium bg-[#F8F9FA]">
                          {item.a}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {/* Email Desk & Guidelines Quick Row */}
            <div className="bg-white rounded-2xl border border-zinc-200/80 divide-y divide-zinc-100 overflow-hidden">
              <a
                href={`mailto:${supportData.supportEmail}?subject=Captain%20Support%20Request`}
                className="p-3.5 flex items-center justify-between hover:bg-zinc-50"
              >
                <div className="flex items-center gap-2.5">
                  <Mail className="size-4 text-blue-600" />
                  <div>
                    <p className="text-xs font-extrabold text-zinc-950">{t("Email Desk")}</p>
                    <p className="text-[11px] text-zinc-500">{supportData.supportEmail}</p>
                  </div>
                </div>
                <ChevronRight className="size-4 text-zinc-400" />
              </a>

              {onOpenGuidelines && (
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(20);
                    onOpenGuidelines();
                  }}
                  className="w-full p-3.5 flex items-center justify-between hover:bg-zinc-50 text-left cursor-pointer"
                >
                  <div className="flex items-center gap-2.5">
                    <FileText className="size-4 text-amber-600" />
                    <div>
                      <p className="text-xs font-extrabold text-zinc-950">{t("View Full Captain SOP & Guidelines")}</p>
                      <p className="text-[11px] text-zinc-500">{t("Standard operating rules, incentives & bonuses")}</p>
                    </div>
                  </div>
                  <ChevronRight className="size-4 text-zinc-400" />
                </button>
              )}

              <div className="px-3.5 py-2.5 flex items-center gap-2 text-[11px] text-zinc-500">
                <MapPin className="size-3.5 text-zinc-400 shrink-0" />
                <span className="truncate">{supportData.hubAddress}</span>
              </div>
            </div>
          </div>
        )}
      </div>

      <RiderBottomNav active="profile" />
    </div>
  );
};

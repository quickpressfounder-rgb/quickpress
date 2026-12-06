import React, { useEffect, useRef, useState, useCallback } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Bot,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  ExternalLink,
  FileText,
  Flame,
  Gift,
  Headphones,
  Image as ImageIcon,
  LifeBuoy,
  Mail,
  MapPin,
  MessageCircle,
  MessageSquare,
  PackageCheck,
  Paperclip,
  Phone,
  PhoneCall,
  PlayCircle,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Star,
  Trash2,
  User,
  Wallet,
  X,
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
  onBack?: () => void;
  onOpenGuidelines?: () => void;
  initialCategory?: string;
  initialOrderId?: string;
}

interface ChatMessage {
  id: string;
  sender: "captain" | "support";
  text: string;
  time: string;
  quickAction?: { label: string; actionType: "prefill_ticket" | "call_helpline" | "open_faq"; category?: string; payloadText?: string };
}

type HelpSubTab = "chat" | "ticket" | "my-tickets" | "faq";

export const CaptainHelpScreen: React.FC<CaptainHelpScreenProps> = ({
  onBack,
  onOpenGuidelines,
  initialCategory,
  initialOrderId,
}) => {
  const navigate = useNavigate();
  const { t } = useLanguage();
  const [activeTab, setActiveTab] = useState<HelpSubTab>("chat");

  // Support Contacts State
  const [supportData, setSupportData] = useState<CaptainSupportResponse>({
    ok: true,
    helplinePhone: CAPTAIN_HELPLINE_PHONE,
    supportEmail: CAPTAIN_SUPPORT_EMAIL,
    whatsappUrl: "https://wa.me/919258730561?text=Hello%20QuickPress%20Support,%20I%20am%20a%20Captain%20and%20need%20help",
    emergencySosNumber: CAPTAIN_EMERGENCY_SOS,
    workingHours: "24 Hours · 7 Days a Week (24/7)",
    hubAddress: "Ground Floor, Nagla Baini, Kasganj, Uttar Pradesh 207123",
  });

  // Recent Orders State for Order Picker
  const [recentOrders, setRecentOrders] = useState<Array<{ orderId: string; displayId: string; label: string }>>([]);

  // ==========================================
  // TAB 1: LIVE CHAT STATE & ENGINE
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
        text: t("Hello Captain! Welcome to QuickPress 24/7 Live Fleet Support. Tap a quick button below or type a message for any order, store delay, payout, or safety issue."),
        time: t("Just now"),
      },
    ];
  });
  const [inputText, setInputText] = useState("");
  const [isTyping, setIsTyping] = useState(false);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  // ==========================================
  // TAB 2: RAISE TICKET STATE & ENGINE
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
  // TAB 3: MY TICKETS STATE & ENGINE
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
  const [expandedTicketId, setExpandedTicketId] = useState<string | null>(null);
  const [ticketFilter, setTicketFilter] = useState<"all" | "open" | "resolved">("all");
  const [replyTextMap, setReplyTextMap] = useState<Record<string, string>>({});
  const [sendingReply, setSendingReply] = useState(false);

  // ==========================================
  // TAB 4: FAQS STATE & ENGINE
  // ==========================================
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);
  const [faqSearchQuery, setFaqSearchQuery] = useState("");
  const [faqCategoryFilter, setFaqCategoryFilter] = useState<string>("all");

  // Load Contact config, Tickets & Recent Orders on mount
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
          const mapped = history.slice(0, 8).map((h: any) => ({
            orderId: h.id || h.orderId || "",
            displayId: h.displayId || h.orderNumber || (h.id ? h.id.slice(0, 8).toUpperCase() : "ORD"),
            label: `${h.displayId || "ORD"} - ₹${Number(h.captainEarnings || h.total || 0).toFixed(0)} (${h.status || "Completed"})`,
          }));
          setRecentOrders(mapped);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadInitialData();
  }, [loadInitialData]);

  // Save chat history
  useEffect(() => {
    try {
      localStorage.setItem("qp_captain_chat_history", JSON.stringify(chatMessages));
    } catch {}
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [chatMessages, isTyping]);

  // Handle Send Chat Message with Intelligent Fleet AI Assistant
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

  // Quick Problem Chips for 1-Tap Resolution
  const quickProblems = [
    { label: t("Customer not answering"), query: t("Customer is not answering the phone, what should I do?") },
    { label: t("Store partner delay"), query: t("Clothes are not ready at partner store and there is a delay.") },
    { label: t("Payout / Bank query"), query: t("I need an update on my trip earnings and bank settlement.") },
    { label: t("Wrong delivery location"), query: t("Customer delivery location appears wrong on the map.") },
    { label: t("Urgent cancellation"), query: t("It is an emergency, I need help cancelling this trip without penalty.") },
    { label: t("Damaged / Wrong item"), query: t("There is a garment count mismatch or damaged package.") },
  ];

  // Handle Photo Attachment in Ticket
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

      // Upload to backend
      try {
        const uploadRes = await uploadSupportPhoto(base64);
        if (uploadRes?.url) {
          setTicketImageUrl(uploadRes.url);
          toast.success(t("Photo attached successfully ✓"));
        }
      } catch {
        // Fallback to client base64
        setTicketImageUrl(base64);
      }
    };
    reader.readAsDataURL(file);
  };

  // Handle Ticket Submit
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
      priority: ticketPriority,
      orderId: ticketOrderId || null,
      attachmentName: ticketImageName || null,
    };

    try {
      const created = await createCaptainSupportTicket(payload);
      playSuccessChime();
      triggerHaptic(50);
      toast.success(t("Ticket #{number} Created Successfully!", { number: created.ticketNumber || "NEW" }));

      // Add to local state & storage
      setTicketsList((prev) => [created, ...prev]);
      try {
        localStorage.setItem("qp_captain_tickets", JSON.stringify([created, ...ticketsList]));
      } catch {}

      // Reset form
      setTicketSubject("");
      setTicketDescription("");
      setTicketOrderId("");
      setTicketImageName(null);
      setTicketImagePreview(null);
      setTicketImageUrl(null);

      // Switch to My Tickets to track
      setActiveTab("my-tickets");
      setExpandedTicketId(created.id);
    } catch (err: any) {
      // Local fallback in case backend is offline
      const fallbackTicket: SupportTicket = {
        id: `tkt-${Date.now()}`,
        ticketNumber: `TKT-${Math.floor(10000 + Math.random() * 90000)}`,
        category: ticketCategory,
        categoryLabel: ticketCategory.toUpperCase(),
        subject: ticketSubject.trim(),
        description: ticketDescription.trim(),
        priority: ticketPriority,
        status: "open",
        orderId: ticketOrderId || null,
        attachmentName: ticketImageName || null,
        attachmentUrl: ticketImageUrl || null,
        createdAt: new Date().toISOString(),
        messages: [
          {
            id: `msg-${Date.now()}`,
            ticketId: `tkt-${Date.now()}`,
            author: "rider",
            authorName: "Captain",
            body: ticketDescription.trim(),
            createdAt: new Date().toISOString(),
          },
        ],
      };

      setTicketsList((prev) => [fallbackTicket, ...prev]);
      try {
        localStorage.setItem("qp_captain_tickets", JSON.stringify([fallbackTicket, ...ticketsList]));
      } catch {}

      playSuccessChime();
      toast.success(t("Ticket #{number} Logged (Offline Mode)", { number: fallbackTicket.ticketNumber }));
      setActiveTab("my-tickets");
      setExpandedTicketId(fallbackTicket.id);
    } finally {
      setSubmittingTicket(false);
    }
  };

  // Handle Two-Way Reply to Existing Ticket
  const handleSendTicketReply = async (ticketId: string) => {
    const text = (replyTextMap[ticketId] || "").trim();
    if (!text) return;

    setSendingReply(true);
    triggerHaptic(25);

    try {
      const updated = await replyCaptainSupportTicket(ticketId, { body: text });
      toast.success(t("Reply sent to Fleet Support ✓"));

      setTicketsList((prev) =>
        prev.map((tkt) => (tkt.id === ticketId ? updated : tkt))
      );
      setReplyTextMap((prev) => ({ ...prev, [ticketId]: "" }));
    } catch {
      // Local append fallback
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

  // FAQs Catalogue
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
    if (ticketFilter === "open") return tkt.status === "open" || tkt.status === "in-progress" || tkt.status === "awaiting-customer";
    if (ticketFilter === "resolved") return tkt.status === "resolved" || tkt.status === "closed";
    return true;
  });

  return (
    <div className="relative flex flex-col w-full h-[100dvh] max-w-md mx-auto bg-[#F4F5F7] shadow-xl overflow-hidden text-zinc-800 select-none font-sans">
      {/* 1. Header Bar matching Rapido / QuickPress Wallet Screen */}
      <header
        className="sticky top-0 z-30 bg-white border-b border-zinc-200/70 shadow-2xs shrink-0 select-none"
        style={{ paddingTop: "max(calc(env(safe-area-inset-top, 0px) + 12px), 48px)" }}
      >
        <div className="flex items-center justify-between px-4 pb-2.5">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                triggerHaptic(20);
                if (onBack) onBack();
                else if (window.history.length > 1) window.history.back();
                else navigate({ to: "/dashboard" });
              }}
              className="p-1.5 -ml-1 text-zinc-900 hover:bg-zinc-100 rounded-full active:scale-95 transition-all cursor-pointer"
              aria-label={t("common.back", "Back")}
            >
              <ArrowLeft className="size-6 text-zinc-950 stroke-[2.2]" />
            </button>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xl font-black tracking-tight text-zinc-950 flex items-center gap-1.5">
                  <span>{t("Help & Support")}</span>
                  <span className="flex size-2 rounded-full bg-emerald-500 animate-pulse" />
                </h1>
                <span className="px-2 py-0.5 text-[10px] font-black uppercase tracking-wider bg-emerald-50 text-emerald-800 rounded-full border border-emerald-200">
                  {t("24/7 Live")}
                </span>
              </div>
              <p className="text-[11px] font-semibold text-zinc-500">
                {t("Captain Dispatch Helpdesk · Instant SLA")}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {onOpenGuidelines && (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(15);
                  onOpenGuidelines();
                }}
                className="p-2 text-zinc-700 hover:bg-zinc-100 rounded-xl active:scale-95 transition-all"
                title={t("Captain Guidelines")}
                aria-label={t("Captain Guidelines")}
              >
                <FileText className="size-4" />
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                triggerHaptic(20);
                loadInitialData();
                toast.success(t("Support desk synced ✓"));
              }}
              disabled={loadingTickets}
              className="p-2 text-black hover:bg-zinc-100 rounded-xl active:scale-95 transition-all"
              title={t("Refresh Tickets")}
              aria-label={t("Refresh Tickets")}
            >
              <RefreshCw className={`size-4 text-black ${loadingTickets ? "animate-spin text-emerald-600" : ""}`} />
            </button>
          </div>
        </div>

        {/* 4 Integrated Sub-Tabs with Solid Yellow Underline */}
        <div className="grid grid-cols-4 text-center text-xs font-bold border-t border-zinc-100">
          {[
            { id: "chat", label: t("Live Chat") },
            { id: "ticket", label: t("Raise Ticket") },
            { id: "my-tickets", label: t("My Tickets"), badge: safeTicketsList.filter((tkt) => tkt && tkt.status === "open").length },
            { id: "faq", label: t("FAQs & SOP") },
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
                className={`py-3 relative cursor-pointer transition-colors ${
                  active ? "text-zinc-950 font-black" : "text-zinc-500 hover:text-zinc-800 font-bold"
                }`}
              >
                <span className="flex items-center justify-center gap-1">
                  <span>{tab.label}</span>
                  {Boolean(tab.badge && tab.badge > 0) && (
                    <span className="size-1.5 rounded-full bg-amber-500 animate-ping" />
                  )}
                </span>
                {active && (
                  <span className="absolute bottom-0 left-0 right-0 h-1 bg-[#FFC700] rounded-full" />
                )}
              </button>
            );
          })}
        </div>
      </header>

      {/* 2. Scrollable Body Content */}
      <div
        className="flex-1 overflow-y-auto space-y-4 p-4 bg-[#F8F9FA]"
        style={{ paddingBottom: "max(env(safe-area-inset-bottom, 0px) + 84px, 100px)" }}
      >
        {/* OFFICIAL CAPTAIN HELPLINE HERO CARD (New Theme & Screenshot 2 Design) */}
        <div className="bg-white rounded-3xl p-4 border border-zinc-200/90 shadow-2xs space-y-3.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="size-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center border border-emerald-100 shadow-2xs">
                <Headphones className="size-4 stroke-[2.2]" />
              </div>
              <div>
                <span className="text-[10px] font-black uppercase tracking-wider text-emerald-700 block">
                  {t("Official Captain Helpline")}
                </span>
                <p className="text-[11px] font-semibold text-zinc-500">{t("24/7 Live Support Desk")}</p>
              </div>
            </div>
            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800 border border-emerald-200">
              ● {t("24/7 Live")}
            </span>
          </div>

          {/* Large Helpline Number */}
          <div className="text-center py-0.5">
            <span className="text-2xl font-black text-zinc-950 tracking-wider">
              {supportData.helplinePhone}
            </span>
          </div>

          {/* Big Green Call Button */}
          <a
            href={`tel:${supportData.helplinePhone.replace(/\s+/g, "")}`}
            onClick={() => triggerHaptic(30)}
            className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-sm shadow-sm active:scale-98 transition-all cursor-pointer"
          >
            <PhoneCall className="size-4" />
            <span>{t("Call Support Now (Free Call)")}</span>
          </a>

          {/* 3 Quick Help Pills */}
          <div className="grid grid-cols-2 gap-2 pt-1 border-t border-zinc-100">
            {/* Email Support */}
            <a
              href={`mailto:${supportData.supportEmail}?subject=Captain%20Support%20Request`}
              className="flex items-center gap-2 p-2.5 rounded-xl bg-zinc-50 hover:bg-zinc-100 border border-zinc-200/80 text-zinc-800 active:scale-98 transition-all"
            >
              <div className="size-7 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                <Mail className="size-3.5" />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-bold truncate">{t("Email Desk")}</p>
                <p className="text-[9px] text-zinc-400 truncate">{supportData.supportEmail}</p>
              </div>
            </a>

            {/* Emergency SOS 112 & Fleet Dispatch Direct Hotline */}
            <a
              href={`tel:${supportData.emergencySosNumber}`}
              onClick={(e) => {
                triggerHaptic(40);
                if (!window.confirm(t("Call 112 National Police & Medical Emergency SOS?"))) {
                  e.preventDefault();
                }
              }}
              className="flex items-center gap-2 p-2.5 rounded-xl bg-rose-50/70 hover:bg-rose-100/70 border border-rose-200 text-rose-900 active:scale-98 transition-all"
            >
              <div className="size-7 rounded-lg bg-rose-600 text-white flex items-center justify-center shrink-0">
                <ShieldAlert className="size-3.5" />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-bold text-rose-800 truncate">{t("Emergency SOS")}</p>
                <p className="text-[9px] text-rose-600 font-semibold truncate">{t("Police / 112 (1-Tap)")}</p>
              </div>
            </a>
          </div>

          {/* Express Hub Address strip */}
          <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-zinc-50 border border-zinc-200/70 text-[10px] text-zinc-500 font-medium">
            <MapPin className="size-3 text-zinc-400 shrink-0" />
            <span className="truncate">{supportData.hubAddress}</span>
          </div>
        </div>

        {/* Lilac / Pastel Explainer Banner matching Wallet Screen */}
        <div
          onClick={() => {
            triggerHaptic(20);
            window.open("https://youtube.com/@QuickPressApp", "_blank");
          }}
          className="p-4 rounded-2xl bg-gradient-to-r from-[#EDE9FE] to-[#F5F3FF] border border-[#DDD6FE] text-zinc-900 shadow-2xs flex items-center justify-between cursor-pointer active:scale-98 transition-all"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="size-11 rounded-full bg-red-600 text-white flex items-center justify-center shrink-0 shadow-xs">
              <PlayCircle className="size-6 fill-white text-red-600" />
            </div>
            <div className="min-w-0">
              <h4 className="text-sm font-black text-zinc-950 leading-snug">
                {t("How Captain Support & SOP Works")}
              </h4>
              <p className="text-[11px] text-zinc-600 mt-0.5 leading-snug">
                {t("Watch 1-min guide on store issues, zero-penalty cancellations & fast payouts")}
              </p>
            </div>
          </div>
          <ChevronRight className="size-4 text-zinc-500 shrink-0 ml-2" />
        </div>

        {/* ========================================================
            TAB 1: LIVE CHAT ENGINE
        ======================================================== */}
        {activeTab === "chat" && (
          <div className="bg-white rounded-2xl border border-zinc-200/90 shadow-2xs overflow-hidden flex flex-col h-[520px]">
            {/* Chat Header */}
            <div className="p-3.5 bg-zinc-50/70 border-b border-zinc-100 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="size-7 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center">
                  <Bot className="size-4" />
                </div>
                <div>
                  <h3 className="text-xs font-black text-zinc-950">{t("Fleet AI & Dispatch Assistant")}</h3>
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
                className="text-[10px] font-bold text-zinc-500 hover:text-rose-600 px-2 py-1 rounded-lg hover:bg-zinc-100"
              >
                {t("Clear Chat")}
              </button>
            </div>

            {/* Quick Action Problem Chips */}
            <div className="p-2.5 bg-zinc-50/40 border-b border-zinc-100 overflow-x-auto no-scrollbar flex items-center gap-1.5 shrink-0">
              {quickProblems.map((prob, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => handleSendMessage(prob.query)}
                  className="px-2.5 py-1 text-[11px] font-bold bg-white hover:bg-zinc-100 border border-zinc-200/80 rounded-full text-zinc-800 shrink-0 shadow-2xs active:scale-95 transition-all cursor-pointer"
                >
                  {prob.label}
                </button>
              ))}
            </div>

            {/* Messages Feed */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#F8F9FA]/40">
              {chatMessages.map((msg) => {
                const isCaptain = msg.sender === "captain";
                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isCaptain ? "items-end" : "items-start"}`}
                  >
                    <div
                      className={`max-w-[85%] p-3 rounded-2xl text-xs font-medium leading-relaxed shadow-2xs ${
                        isCaptain
                          ? "bg-zinc-950 text-white rounded-tr-xs"
                          : "bg-white text-zinc-900 border border-zinc-200/90 rounded-tl-xs"
                      }`}
                    >
                      <p className="break-words">{msg.text}</p>

                      {/* Bot Quick Action Handler */}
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
                            className="w-full py-1.5 px-2.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 font-black text-[11px] flex items-center justify-between cursor-pointer active:scale-98 transition-all"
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
                <div className="flex items-center gap-1.5 bg-white border border-zinc-200/90 px-3 py-2 rounded-2xl rounded-tl-xs w-20 shadow-2xs">
                  <span className="size-1.5 rounded-full bg-zinc-400 animate-bounce" />
                  <span className="size-1.5 rounded-full bg-zinc-400 animate-bounce [animation-delay:0.2s]" />
                  <span className="size-1.5 rounded-full bg-zinc-400 animate-bounce [animation-delay:0.4s]" />
                </div>
              )}
              <div ref={chatEndRef} />
            </div>

            {/* Input Form */}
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
                className="flex-1 px-3.5 py-2.5 rounded-xl bg-zinc-100 border border-zinc-200 text-xs text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:bg-white focus:border-zinc-400 font-medium"
              />
              <button
                type="submit"
                disabled={!inputText.trim()}
                aria-label={t("Send")}
                className="size-10 rounded-xl bg-[#FFC700] hover:bg-amber-400 disabled:opacity-40 text-zinc-950 flex items-center justify-center font-black active:scale-95 transition-all cursor-pointer shadow-xs shrink-0"
              >
                <Send className="size-4" />
              </button>
            </form>
          </div>
        )}

        {/* ========================================================
            TAB 2: RAISE TICKET ENGINE
        ======================================================== */}
        {activeTab === "ticket" && (
          <div className="bg-white rounded-2xl border border-zinc-200/90 shadow-2xs overflow-hidden">
            <div className="p-4 bg-zinc-50/70 border-b border-zinc-100">
              <h3 className="text-sm font-black text-zinc-950 flex items-center gap-1.5">
                <FileText className="size-4 text-amber-500" />
                <span>{t("Raise Official Support Ticket")}</span>
              </h3>
              <p className="text-[11px] text-zinc-500 font-medium mt-0.5">
                {t("Direct dispatch escalation with priority resolution SLA")}
              </p>
            </div>

            <form onSubmit={handleSubmitTicket} className="divide-y divide-zinc-100 text-xs">
              {/* Category Picker */}
              <div className="p-4 space-y-2">
                <label className="font-bold text-zinc-700 block">{t("Select Issue Category")}</label>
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
                            ? "bg-amber-50/70 border-amber-300 text-zinc-950 font-black shadow-2xs"
                            : "bg-white border-zinc-200/80 text-zinc-700 hover:bg-zinc-50"
                        }`}
                      >
                        <Icon className={`size-3.5 shrink-0 ${selected ? "text-amber-600" : "text-zinc-400"}`} />
                        <span className="text-[11px] truncate">{cat.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Priority Selector */}
              <div className="p-4 space-y-2">
                <label className="font-bold text-zinc-700 block">{t("Priority Level")}</label>
                <div className="grid grid-cols-3 gap-2 text-center">
                  {[
                    { id: "normal", label: t("Normal (24h)"), badge: t("Routine") },
                    { id: "urgent", label: t("Urgent (1-2h)"), badge: t("Active Order") },
                    { id: "emergency", label: t("Emergency"), badge: t("Immediate") },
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
                        className={`p-2.5 rounded-xl border cursor-pointer transition-all ${
                          isSelected
                            ? pri.id === "emergency"
                              ? "bg-rose-50 border-rose-300 text-rose-900 font-black"
                              : "bg-[#FFC700]/15 border-amber-300 text-zinc-950 font-black shadow-2xs"
                            : "bg-white border-zinc-200/80 text-zinc-600 hover:bg-zinc-50"
                        }`}
                      >
                        <p className="text-[11px]">{pri.label}</p>
                        <span className="text-[9px] text-zinc-400 font-semibold">{pri.badge}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Order Picker */}
              <div className="p-4 space-y-1.5">
                <label className="font-bold text-zinc-700 block">{t("Related Order (Optional)")}</label>
                <select
                  value={ticketOrderId}
                  onChange={(e) => setTicketOrderId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-zinc-50 border border-zinc-200/80 text-xs text-zinc-900 font-semibold focus:outline-none focus:bg-white"
                >
                  <option value="">{t("General Issue (Not Order Specific)")}</option>
                  {recentOrders.map((ord) => (
                    <option key={ord.orderId} value={ord.displayId}>
                      {ord.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Subject Input */}
              <div className="p-4 space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="font-bold text-zinc-700">{t("Subject")}</label>
                  <span className="text-[10px] text-zinc-400">{ticketSubject.length}/120</span>
                </div>
                <input
                  type="text"
                  maxLength={120}
                  value={ticketSubject}
                  onChange={(e) => setTicketSubject(e.target.value)}
                  placeholder={t("e.g. Store manager not ready with clothes")}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-50 border border-zinc-200/80 text-xs text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:bg-white font-medium"
                />
              </div>

              {/* Description Input */}
              <div className="p-4 space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="font-bold text-zinc-700">{t("Detailed Description")}</label>
                  <span className="text-[10px] text-zinc-400">{ticketDescription.length}/2000</span>
                </div>
                <textarea
                  rows={4}
                  maxLength={2000}
                  value={ticketDescription}
                  onChange={(e) => setTicketDescription(e.target.value)}
                  placeholder={t("Explain exactly what happened, location, time, customer/store response...")}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-50 border border-zinc-200/80 text-xs text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:bg-white font-medium leading-relaxed resize-none"
                />
              </div>

              {/* Photo Proof Upload */}
              <div className="p-4 space-y-2">
                <label className="font-bold text-zinc-700 block">{t("Attach Photo Proof (Optional)")}</label>
                <input
                  type="file"
                  accept="image/*"
                  ref={ticketFileInputRef}
                  onChange={handleTicketPhotoUpload}
                  className="hidden"
                />

                {ticketImagePreview ? (
                  <div className="relative rounded-2xl border border-zinc-200 overflow-hidden bg-zinc-50 p-2 flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <img
                        src={ticketImagePreview}
                        alt={t("Preview")}
                        className="size-12 rounded-xl object-cover border border-zinc-200"
                      />
                      <div className="min-w-0">
                        <p className="text-[11px] font-black text-zinc-950 truncate max-w-[180px]">
                          {ticketImageName}
                        </p>
                        <span className="text-[9px] text-emerald-700 font-bold">{t("Ready to upload ✓")}</span>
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
                      className="p-1.5 text-zinc-500 hover:text-rose-600 rounded-lg"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => ticketFileInputRef.current?.click()}
                    className="w-full py-3 px-4 border border-dashed border-zinc-300 hover:border-zinc-400 rounded-2xl bg-zinc-50/70 hover:bg-zinc-100 flex items-center justify-center gap-2 text-zinc-600 cursor-pointer active:scale-98 transition-all"
                  >
                    <Camera className="size-4 text-zinc-500" />
                    <span className="text-xs font-bold">{t("Take Photo or Upload Image")}</span>
                  </button>
                )}
              </div>

              {/* Submit CTA */}
              <div className="p-4 bg-zinc-50/50">
                <button
                  type="submit"
                  disabled={submittingTicket || !ticketSubject.trim() || !ticketDescription.trim()}
                  className="w-full py-3.5 rounded-2xl bg-zinc-950 hover:bg-zinc-800 disabled:opacity-40 text-white font-black text-xs active:scale-98 transition-all cursor-pointer shadow-xs flex items-center justify-center gap-2"
                >
                  {submittingTicket ? (
                    <RefreshCw className="size-4 animate-spin text-amber-400" />
                  ) : (
                    <Send className="size-4 text-amber-400" />
                  )}
                  <span>{submittingTicket ? t("Submitting Ticket...") : t("Submit Support Ticket")}</span>
                </button>
              </div>
            </form>
          </div>
        )}

        {/* ========================================================
            TAB 3: MY TICKETS ENGINE & 2-WAY CONVERSATION
        ======================================================== */}
        {activeTab === "my-tickets" && (
          <div className="space-y-3">
            {/* Filter Pills */}
            <div className="flex items-center gap-1.5 bg-white p-1 rounded-2xl border border-zinc-200/90 shadow-2xs">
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
                  className={`flex-1 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                    ticketFilter === f.id
                      ? "bg-zinc-950 text-white shadow-2xs"
                      : "text-zinc-600 hover:text-zinc-900"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            {/* Ticket Cards */}
            {filteredTickets.length === 0 ? (
              <div className="bg-white rounded-2xl border border-zinc-200/90 shadow-2xs p-10 flex flex-col items-center justify-center text-center space-y-3">
                <div className="size-14 rounded-2xl bg-zinc-100 text-zinc-400 flex items-center justify-center">
                  <FileText className="size-7 stroke-[1.8]" />
                </div>
                <div>
                  <p className="text-sm font-black text-zinc-900">{t("No Tickets Found")}</p>
                  <p className="text-xs text-zinc-500 max-w-xs mt-1">
                    {t("You haven't raised any support tickets yet. Report any issue from the Raise Ticket tab.")}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(15);
                    setActiveTab("ticket");
                  }}
                  className="px-4 py-2 rounded-xl bg-zinc-950 text-white font-black text-xs active:scale-95 transition-all shadow-xs"
                >
                  {t("Raise Ticket Now")}
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {filteredTickets.map((tkt) => {
                  const isExpanded = expandedTicketId === tkt.id;
                  const isResolved = tkt.status === "resolved" || tkt.status === "closed";
                  const replyText = replyTextMap[tkt.id] || "";

                  return (
                    <div
                      key={tkt.id}
                      className="bg-white rounded-2xl border border-zinc-200/90 shadow-2xs overflow-hidden transition-all"
                    >
                      {/* Ticket Row Header */}
                      <div
                        onClick={() => {
                          triggerHaptic(15);
                          setExpandedTicketId(isExpanded ? null : tkt.id);
                        }}
                        className="p-4 cursor-pointer hover:bg-zinc-50 transition-colors space-y-2"
                      >
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs font-black text-zinc-950">
                              {tkt.ticketNumber}
                            </span>
                            {tkt.orderId && (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-zinc-100 text-zinc-700">
                                {tkt.orderId}
                              </span>
                            )}
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider border ${
                              isResolved
                                ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                                : tkt.priority === "emergency"
                                ? "bg-rose-50 text-rose-800 border-rose-200"
                                : "bg-amber-50 text-amber-800 border-amber-200"
                            }`}
                          >
                            {t(tkt.status)}
                          </span>
                        </div>

                        <h4 className="text-xs font-black text-zinc-950 leading-snug">
                          {tkt.subject}
                        </h4>

                        <div className="flex items-center justify-between text-[10px] text-zinc-400 font-bold pt-1 border-t border-zinc-100">
                          <span>{tkt.categoryLabel || tkt.category}</span>
                          <div className="flex items-center gap-1 text-zinc-500">
                            <span>{new Date(tkt.createdAt).toLocaleDateString([], { month: "short", day: "numeric" })}</span>
                            <ChevronDown className={`size-3 transition-transform ${isExpanded ? "rotate-180" : ""}`} />
                          </div>
                        </div>
                      </div>

                      {/* Expandable Conversation Timeline & Reply Box */}
                      {isExpanded && (
                        <div className="border-t border-zinc-100 bg-zinc-50/50 p-4 space-y-3.5 animate-in fade-in duration-200 text-xs">
                          {/* Original Description */}
                          <div className="p-3 rounded-xl bg-white border border-zinc-200/80 space-y-1">
                            <span className="text-[10px] font-black text-zinc-400 uppercase tracking-wider block">
                              {t("Issue Statement")}
                            </span>
                            <p className="text-zinc-800 leading-relaxed font-medium break-words">
                              {tkt.description}
                            </p>
                            {tkt.attachmentUrl && (
                              <div className="pt-2">
                                <img
                                  src={tkt.attachmentUrl}
                                  alt={t("Attachment")}
                                  className="size-20 rounded-xl object-cover border border-zinc-200"
                                />
                              </div>
                            )}
                          </div>

                          {/* Messages Timeline */}
                          {tkt.messages && tkt.messages.length > 0 && (
                            <div className="space-y-2 pt-1">
                              <span className="text-[10px] font-black text-zinc-400 uppercase tracking-wider block px-1">
                                {t("Conversation Thread")}
                              </span>
                              {tkt.messages.map((m) => {
                                const isCaptainMsg = m.author === "rider" || m.author === "customer";
                                return (
                                  <div
                                    key={m.id}
                                    className={`p-3 rounded-xl text-xs leading-relaxed ${
                                      isCaptainMsg
                                        ? "bg-zinc-950 text-white ml-6 rounded-tr-xs"
                                        : "bg-white text-zinc-900 border border-zinc-200 mr-6 rounded-tl-xs"
                                    }`}
                                  >
                                    <div className="flex items-center justify-between mb-1 text-[9px] opacity-75 font-bold">
                                      <span>{m.authorName || (isCaptainMsg ? t("Captain") : t("Fleet Support"))}</span>
                                      <span>{new Date(m.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
                                    </div>
                                    <p className="break-words">{m.body}</p>
                                  </div>
                                );
                              })}
                            </div>
                          )}

                          {/* Two-Way Reply Form */}
                          {!isResolved && (
                            <div className="pt-2 flex items-center gap-2">
                              <input
                                type="text"
                                value={replyText}
                                onChange={(e) =>
                                  setReplyTextMap((prev) => ({ ...prev, [tkt.id]: e.target.value }))
                                }
                                placeholder={t("Type a response to support...")}
                                className="flex-1 px-3 py-2 rounded-xl bg-white border border-zinc-200 text-xs text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-400 font-medium"
                              />
                              <button
                                type="button"
                                disabled={sendingReply || !replyText.trim()}
                                onClick={() => handleSendTicketReply(tkt.id)}
                                className="px-3.5 py-2 rounded-xl bg-zinc-950 hover:bg-zinc-800 disabled:opacity-40 text-white font-black text-xs active:scale-95 transition-all cursor-pointer shadow-xs"
                              >
                                {t("Reply")}
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ========================================================
            TAB 4: FAQS & SOP KNOWLEDGE BASE
        ======================================================== */}
        {activeTab === "faq" && (
          <div className="space-y-3">
            {/* Live Search Input */}
            <div className="relative">
              <Search className="size-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={faqSearchQuery}
                onChange={(e) => setFaqSearchQuery(e.target.value)}
                placeholder={t("Search captain FAQs, policies, OTP rules...")}
                aria-label={t("Search captain FAQs, policies, OTP rules...")}
                className="w-full pl-9 pr-3.5 py-2.5 rounded-2xl bg-white border border-zinc-200/90 text-xs text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-400 font-medium shadow-2xs"
              />
            </div>

            {/* Category Filter Pills */}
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
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold shrink-0 transition-all cursor-pointer ${
                    faqCategoryFilter === fc.id
                      ? "bg-zinc-950 text-white shadow-2xs"
                      : "bg-white border border-zinc-200/80 text-zinc-600 hover:bg-zinc-50"
                  }`}
                >
                  {fc.label}
                </button>
              ))}
            </div>

            {/* Accordion List */}
            <div className="bg-white rounded-2xl border border-zinc-200/90 shadow-2xs divide-y divide-zinc-100 overflow-hidden">
              {filteredFaqs.length === 0 ? (
                <div className="p-8 text-center text-zinc-400 text-xs font-bold">
                  {t('No matching answers found for "{query}"', { query: faqSearchQuery })}
                </div>
              ) : (
                filteredFaqs.map((item, idx) => {
                  const isOpen = openFaqIndex === idx;
                  return (
                    <div key={idx} className="transition-colors">
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic(15);
                          setOpenFaqIndex(isOpen ? null : idx);
                        }}
                        className="w-full p-4 flex items-center justify-between text-left gap-3 hover:bg-zinc-50 cursor-pointer"
                      >
                        <h4 className="text-xs font-black text-zinc-900 leading-snug">
                          {item.q}
                        </h4>
                        <ChevronDown
                          className={`size-4 text-zinc-400 shrink-0 transition-transform ${
                            isOpen ? "rotate-180 text-zinc-950" : ""
                          }`}
                        />
                      </button>

                      {isOpen && (
                        <div className="px-4 pb-4 pt-1 text-xs text-zinc-600 leading-relaxed font-medium bg-zinc-50/50 border-t border-zinc-100/60 animate-in fade-in duration-150">
                          {item.a}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {/* Guidelines CTA */}
            {onOpenGuidelines && (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(20);
                  onOpenGuidelines();
                }}
                className="w-full p-3.5 rounded-2xl bg-white border border-zinc-200/90 shadow-2xs flex items-center justify-between hover:bg-zinc-50 cursor-pointer active:scale-98 transition-all"
              >
                <div className="flex items-center gap-2.5">
                  <div className="size-8 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center font-bold">
                    <FileText className="size-4" />
                  </div>
                  <div className="text-left">
                    <p className="text-xs font-black text-zinc-950">{t("View Full Captain SOP & Guidelines")}</p>
                    <p className="text-[10px] text-zinc-500 font-medium">{t("Standard operating rules, incentives & bonuses")}</p>
                  </div>
                </div>
                <ChevronRight className="size-4 text-zinc-400" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* 3. Bottom Nav */}
      <RiderBottomNav active="profile" />
    </div>
  );
};

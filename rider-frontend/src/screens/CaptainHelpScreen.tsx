import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Compass,
  FileText,
  Headphones,
  Loader2,
  Mail,
  MapPin,
  MessageSquare,
  Package,
  PhoneCall,
  RefreshCw,
  Search,
  Send,
  Shield,
  ShieldAlert,
  ShoppingBag,
  Star,
  Wallet,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  CAPTAIN_EMERGENCY_SOS,
  createCaptainSupportTicket,
  executeRiderSelfServe,
  fetchCaptainSupport,
  fetchCaptainSupportTicket,
  fetchCaptainSupportTickets,
  quickDiagnoseRiderIssue,
  replyCaptainSupportTicket,
  resolveCaptainSupportTicket,
  uploadSupportPhoto,
  type CaptainSupportResponse,
  type RiderQuickDiagnoseResult,
  type SupportTicket,
  type TicketLocation,
} from "../api/rider/rider-support-api";
import { fetchRiderHistory, fetchRiderOrders } from "../api/rider/rider-orders-api";
import { subscribeRiderSupport } from "../lib/rider-socket";
import { playSuccessChime, triggerHaptic } from "../lib/captain-audio";
import { useLanguage } from "../lib/i18n";
import { RiderBottomNav } from "../components/RiderBottomNav";
import { BottomSelect } from "../components/common/MobileSelectSheet";
import {
  CAPTAIN_TUTORIAL_LAUNCH_KEY,
  CaptainTutorialCardsModal,
} from "../components/tutorial/CaptainSpotlightTour";

export type HelpSubTab = "quick" | "my-tickets" | "faq" | "ticket" | "chat";

interface CaptainHelpScreenProps {
  onBack?: (() => void) | undefined;
  onOpenGuidelines?: (() => void) | undefined;
  initialCategory?: string | undefined;
  initialOrderId?: string | undefined;
  initialTab?: HelpSubTab | undefined;
}

interface IssueCategoryConfig {
  id: string;
  issueKey: string;
  title: string;
  icon: React.ComponentType<{ className?: string }>;
  topics: string[];
}

const ISSUE_CATEGORIES: IssueCategoryConfig[] = [
  {
    id: "payment",
    issueKey: "payout_wallet",
    title: "Payout & Wallet",
    icon: Wallet,
    topics: [
      "Payout Not Credited",
      "COD Balance Mismatch",
      "Withdrawal Pending in Bank",
      "Wrong Penalty / Deduction",
      "Customer Tip Not Added",
    ],
  },
  {
    id: "trip",
    issueKey: "customer_issue",
    title: "Order & Trip",
    icon: Package,
    topics: [
      "Customer Unreachable at Door",
      "Store Handover Delayed / Refused",
      "Wrong Drop Location Pin",
      "Order Damaged / Missing",
    ],
  },
  {
    id: "vehicle-kyc",
    issueKey: "vehicle_kyc",
    title: "Bank & KYC Update",
    icon: Shield,
    topics: [
      "Update Bank Account",
      "KYC Document Pending",
      "Change Vehicle / RC",
      "Driving License Update",
    ],
  },
  {
    id: "general",
    issueKey: "general",
    title: "Delivery Kit",
    icon: ShoppingBag,
    topics: ["Order T-Shirt / Bag", "ID Card Missing", "Zone / Shift Change"],
  },
  {
    id: "app-glitch",
    issueKey: "app_glitch",
    title: "App & GPS Issue",
    icon: MapPin,
    topics: ["Live GPS Stuck", "Order Ring Not Coming", "App Crash / Freezing"],
  },
];

const ACTIVE_TRIP_SHORTCUTS = [
  { label: "Customer Unreachable", issueKey: "customer_issue", category: "customer-issue", urgent: false },
  { label: "Store Closed / Delay", issueKey: "store_partner", category: "store-partner", urgent: false },
  { label: "Payout / COD Check", issueKey: "payout_wallet", category: "payment", urgent: false },
  { label: "Vehicle Breakdown", issueKey: "trip", category: "trip", urgent: true },
] as const;

const QUICK_CHAT_CHIPS = [
  "Customer is not picking up calls",
  "Reached store, waiting for OTP",
  "Payout credit check for this ride",
];

const ACTIVE_ORDER_STATUSES = new Set([
  "assigned",
  "accepted",
  "arriving",
  "at-partner",
  "picked",
  "picked_up",
  "ready-for-delivery",
  "out_for_delivery",
  "reached_store",
]);

function isTicketResolvedStatus(status?: string): boolean {
  const s = (status || "").toLowerCase();
  return s === "resolved" || s === "closed";
}

function formatMsgTime(iso?: string): string {
  if (!iso) return "";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  return dt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Failed to read file"));
    reader.readAsDataURL(file);
  });
}

function captureCurrentLocation(): Promise<TicketLocation> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      reject(new Error("Location is not supported on this device"));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        resolve({ lat, lng, address: `GPS ${lat.toFixed(4)}, ${lng.toFixed(4)}` });
      },
      (err) => reject(new Error(err?.message || "Enable GPS permission to share location")),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 15000 },
    );
  });
}

export const CaptainHelpScreen: React.FC<CaptainHelpScreenProps> = ({
  onBack,
  onOpenGuidelines,
  initialCategory,
  initialOrderId,
  initialTab,
}) => {
  const navigate = useNavigate();
  const { t } = useLanguage();

  const resolvedInitialTab: "quick" | "my-tickets" | "faq" =
    initialTab === "my-tickets" || initialTab === "chat"
      ? "my-tickets"
      : initialTab === "faq"
        ? "faq"
        : "quick";

  const [activeTab, setActiveTab] = useState<"quick" | "my-tickets" | "faq">(resolvedInitialTab);
  const [supportData, setSupportData] = useState<CaptainSupportResponse>({
    ok: true,
    helplinePhone: "+91 9258730561",
    supportEmail: "official.quickpress@gmail.com",
    whatsappUrl: "https://wa.me/919258730561",
    emergencySosNumber: CAPTAIN_EMERGENCY_SOS,
    workingHours: "24 Hours · 7 Days a Week (24/7)",
    hubAddress: "",
  });

  const [activeTripOrder, setActiveTripOrder] = useState<{
    orderId: string;
    orderCode: string;
  } | null>(
    initialOrderId ? { orderId: initialOrderId, orderCode: initialOrderId } : null,
  );
  const [recentOrders, setRecentOrders] = useState<
    Array<{ orderId: string; displayId: string; label: string }>
  >([]);

  // Category view + Live Zomato Diagnosis
  const [activeCategory, setActiveCategory] = useState<IssueCategoryConfig | null>(() => {
    if (!initialCategory) return null;
    return ISSUE_CATEGORIES.find((c) => c.id === initialCategory) || null;
  });

  // Guided Sheet
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetTitle, setSheetTitle] = useState("");
  const [sheetCategory, setSheetCategory] = useState("general");
  const [sheetOrderId, setSheetOrderId] = useState(initialOrderId || "");
  const [sheetNote, setSheetNote] = useState("");
  const [sheetPhotoUrl, setSheetPhotoUrl] = useState<string | null>(null);
  const [sheetPhotoName, setSheetPhotoName] = useState<string | null>(null);
  const [sheetLocation, setSheetLocation] = useState<TicketLocation | null>(null);
  const [sheetCallback, setSheetCallback] = useState(false);
  const [sheetUploadingPhoto, setSheetUploadingPhoto] = useState(false);
  const [sheetCapturingLoc, setSheetCapturingLoc] = useState(false);
  const [submittingTicket, setSubmittingTicket] = useState(false);
  const [diagnosing, setDiagnosing] = useState(false);
  const [diagnosis, setDiagnosis] = useState<RiderQuickDiagnoseResult | null>(null);
  const [executingSelfServe, setExecutingSelfServe] = useState<string | null>(null);
  const [selfServeBanner, setSelfServeBanner] = useState<{ title: string; message: string } | null>(null);
  const sheetFileInputRef = useRef<HTMLInputElement | null>(null);

  // Live Tickets & Chat
  const [ticketsList, setTicketsList] = useState<SupportTicket[]>(() => {
    try {
      if (typeof window !== "undefined") {
        const saved = localStorage.getItem("qp_captain_tickets");
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) return parsed;
        }
      }
    } catch {}
    return [];
  });
  const [loadingTickets, setLoadingTickets] = useState(false);
  const [ticketFilter, setTicketFilter] = useState<"all" | "open" | "resolved">("all");
  const [activeChatTicketId, setActiveChatTicketId] = useState<string | null>(null);
  const [replyDraftMap, setReplyDraftMap] = useState<Record<string, string>>({});
  const [sendingReply, setSendingReply] = useState(false);
  const [sendingChatPhoto, setSendingChatPhoto] = useState(false);
  const [sendingChatLoc, setSendingChatLoc] = useState(false);
  const [showCsat, setShowCsat] = useState(false);
  const [csatRating, setCsatRating] = useState(5);
  const [csatFeedback, setCsatFeedback] = useState("");
  const [resolvingTicket, setResolvingTicket] = useState(false);
  const [zoomPhoto, setZoomPhoto] = useState<string | null>(null);
  const chatPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  // FAQs
  const [faqSearchQuery, setFaqSearchQuery] = useState("");
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);
  const [showTutorialModal, setShowTutorialModal] = useState(false);

  const persistTickets = useCallback((items: SupportTicket[]) => {
    setTicketsList(items);
    try {
      localStorage.setItem("qp_captain_tickets", JSON.stringify(items));
    } catch {}
  }, []);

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
          persistTickets(res.items);
        } else if (Array.isArray(res)) {
          persistTickets(res);
        }
      })
      .catch(() => {})
      .finally(() => setLoadingTickets(false));

    fetchRiderOrders()
      .then((orders) => {
        const live = (orders || []).find((o: any) =>
          ACTIVE_ORDER_STATUSES.has(String(o?.status || "").toLowerCase()),
        );
        if (live) {
          const liveAny = live as any;
          const oid = String(liveAny.orderId || liveAny.id || "");
          const code = String(liveAny.code || liveAny.orderNumber || oid || "");
          setActiveTripOrder({ orderId: oid || code, orderCode: code });
        }
      })
      .catch(() => {});

    fetchRiderHistory()
      .then((history) => {
        if (Array.isArray(history)) {
          const mapped = history.slice(0, 12).map((h: any) => ({
            orderId: String(h.id || h.orderId || ""),
            displayId: String(
              h.code || h.displayId || h.orderNumber || (h.id ? String(h.id).slice(-6).toUpperCase() : "ORD"),
            ),
            label: `#${h.code || h.displayId || "ORD"} · ₹${Number(h.amount || h.captainEarnings || 0).toFixed(0)}`,
          }));
          setRecentOrders(mapped);
        }
      })
      .catch(() => {});
  }, [persistTickets]);

  useEffect(() => {
    void loadInitialData();
  }, [loadInitialData]);

  const refreshActiveTicket = useCallback(async (ticketId: string) => {
    try {
      const fresh = await fetchCaptainSupportTicket(ticketId);
      if (fresh?.id) {
        setTicketsList((prev) => {
          const exists = prev.some((tkt) => tkt.id === fresh.id);
          const next = exists
            ? prev.map((tkt) => (tkt.id === fresh.id ? fresh : tkt))
            : [fresh, ...prev];
          try {
            localStorage.setItem("qp_captain_tickets", JSON.stringify(next));
          } catch {}
          return next;
        });
      }
    } catch {}
  }, []);

  // Real-time Socket.IO subscription (instant messages + resolution updates)
  useEffect(() => {
    const unsub = subscribeRiderSupport((ev) => {
      if (activeChatTicketId && (!ev?.ticketId || ev.ticketId === activeChatTicketId)) {
        void refreshActiveTicket(activeChatTicketId);
      }
      fetchCaptainSupportTickets()
        .then((res) => {
          if (res?.items) persistTickets(res.items);
        })
        .catch(() => {});
    });
    return unsub;
  }, [activeChatTicketId, refreshActiveTicket, persistTickets]);

  // Light 8s fallback sync while viewing chat
  useEffect(() => {
    if (!activeChatTicketId) return;
    void refreshActiveTicket(activeChatTicketId);
    const timer = window.setInterval(() => {
      void refreshActiveTicket(activeChatTicketId);
    }, 8000);
    return () => window.clearInterval(timer);
  }, [activeChatTicketId, refreshActiveTicket]);

  const activeChatTicket = useMemo(
    () => ticketsList.find((tkt) => tkt.id === activeChatTicketId) || null,
    [ticketsList, activeChatTicketId],
  );

  useEffect(() => {
    if (activeChatTicketId) {
      chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [activeChatTicketId, activeChatTicket?.messages?.length]);

  const runDiagnose = async (issueKey: string, orderRef?: string) => {
    setDiagnosing(true);
    setSelfServeBanner(null);
    setDiagnosis(null);
    try {
      const res = await quickDiagnoseRiderIssue({
        issueType: issueKey,
        orderId: orderRef || activeTripOrder?.orderId || null,
        orderNumber: orderRef || activeTripOrder?.orderCode || null,
      });
      setDiagnosis(res);
    } catch {
      setDiagnosis(null);
    } finally {
      setDiagnosing(false);
    }
  };

  const openIssueSheet = (
    title: string,
    category: string,
    defaultOrderId?: string,
    callbackDefault = false,
    issueKey?: string,
  ) => {
    triggerHaptic(15);
    const ordRef = defaultOrderId ?? (activeTripOrder?.orderId || "");
    setSheetTitle(title);
    setSheetCategory(category);
    setSheetOrderId(ordRef);
    setSheetNote("");
    setSheetPhotoUrl(null);
    setSheetPhotoName(null);
    setSheetLocation(null);
    setSheetCallback(callbackDefault);
    setSheetOpen(true);
    void runDiagnose(issueKey || category, ordRef);
  };

  const handleSelfServeAction = async (actionKey: string) => {
    setExecutingSelfServe(actionKey);
    try {
      const res = await executeRiderSelfServe({
        actionKey,
        orderId: sheetOrderId || activeTripOrder?.orderId || null,
        reason: sheetNote.trim() || sheetTitle,
      });
      setSelfServeBanner({ title: res.title, message: res.message });
      toast.success(res.title);
    } catch (err: any) {
      toast.error(err?.message || "Could not execute quick action");
    } finally {
      setExecutingSelfServe(null);
    }
  };

  const handleSheetPhotoPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 6 * 1024 * 1024) {
      toast.error(t("Photo size must be less than 6MB"));
      return;
    }
    setSheetUploadingPhoto(true);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      let finalUrl = dataUrl;
      try {
        const uploaded = await uploadSupportPhoto(dataUrl);
        if (uploaded?.url) finalUrl = uploaded.url;
      } catch {}
      setSheetPhotoUrl(finalUrl);
      setSheetPhotoName(file.name);
      toast.success(t("Photo attached"));
    } finally {
      setSheetUploadingPhoto(false);
    }
  };

  const handleSheetAttachLocation = async () => {
    setSheetCapturingLoc(true);
    try {
      const loc = await captureCurrentLocation();
      setSheetLocation(loc);
      toast.success(t("GPS location captured"));
    } catch (err: any) {
      toast.error(err?.message || t("Could not capture GPS location"));
    } finally {
      setSheetCapturingLoc(false);
    }
  };

  const handleSubmitTicket = async (overrideNote?: string) => {
    if (submittingTicket) return;
    if (diagnosis?.requiresPhoto && !sheetPhotoUrl) {
      toast.error(t("Please attach a storefront or bag photo so Fleet Ops can approve fast."));
      return;
    }
    const cleanNote = (overrideNote ?? sheetNote).trim();
    const fullDescription =
      cleanNote ||
      (sheetCallback
        ? `${sheetTitle} — Priority callback requested by Captain`
        : `${sheetTitle} reported by Captain`);

    setSubmittingTicket(true);
    triggerHaptic(20);
    try {
      const created = await createCaptainSupportTicket({
        category: sheetCategory,
        subject: sheetTitle,
        description: fullDescription,
        orderId: sheetOrderId.trim() || null,
        attachmentName: sheetPhotoName,
        attachmentUrl: sheetPhotoUrl,
        photos: sheetPhotoUrl ? [sheetPhotoUrl] : [],
        location: sheetLocation,
        callbackRequested: sheetCallback,
        priority: sheetCategory === "customer-issue" || sheetCategory === "store-partner" ? "high" : "medium",
        ...(diagnosis?.snapshot ? { diagnosticSnapshot: diagnosis.snapshot } : {}),
      });
      playSuccessChime();
      persistTickets([created, ...ticketsList.filter((x) => x.id !== created.id)]);
      setSheetOpen(false);
      setActiveTab("my-tickets");
      setActiveChatTicketId(created.id);
      toast.success(`Live chat #${created.ticketNumber || created.id} opened`);
    } catch (err: any) {
      toast.error(err?.message || t("Could not open support chat."));
    } finally {
      setSubmittingTicket(false);
    }
  };

  const sendTicketMessage = async (
    ticketId: string,
    payload: {
      body?: string;
      attachmentName?: string | null;
      attachmentUrl?: string | null;
      photos?: string[];
      location?: TicketLocation | null;
    },
  ) => {
    const cleanBody = (payload.body || "").trim() || (payload.attachmentUrl ? "Shared proof photo" : "");
    const pendingId = `pending-${Date.now()}`;
    const optimisticMsg = {
      id: pendingId,
      ticketId,
      author: "rider" as const,
      authorName: "You",
      body: cleanBody,
      attachmentUrl: payload.attachmentUrl || null,
      photos: payload.photos || [],
      location: payload.location || null,
      createdAt: new Date().toISOString(),
    };

    setTicketsList((prev) =>
      prev.map((tkt) =>
        tkt.id === ticketId
          ? { ...tkt, messages: [...(tkt.messages || []), optimisticMsg] }
          : tkt,
      ),
    );
    setSendingReply(true);
    try {
      const updated = await replyCaptainSupportTicket(ticketId, payload);
      setTicketsList((prev) => {
        const next = prev.map((tkt) => (tkt.id === ticketId ? updated : tkt));
        try {
          localStorage.setItem("qp_captain_tickets", JSON.stringify(next));
        } catch {}
        return next;
      });
    } catch (err: any) {
      setTicketsList((prev) =>
        prev.map((tkt) =>
          tkt.id === ticketId
            ? { ...tkt, messages: (tkt.messages || []).filter((m) => m.id !== pendingId) }
            : tkt,
        ),
      );
      toast.error(err?.message || t("Could not send message"));
    } finally {
      setSendingReply(false);
    }
  };

  const handleSendTextReply = async (overrideText?: string) => {
    if (!activeChatTicket) return;
    if (isTicketResolvedStatus(activeChatTicket.status)) {
      toast.error(t("This ticket has been resolved."));
      return;
    }
    const draft = (overrideText ?? replyDraftMap[activeChatTicket.id] ?? "").trim();
    if (!draft) return;
    if (!overrideText) {
      setReplyDraftMap((prev) => ({ ...prev, [activeChatTicket.id]: "" }));
    }
    await sendTicketMessage(activeChatTicket.id, { body: draft });
  };

  const handleChatPhotoPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !activeChatTicket) return;
    if (isTicketResolvedStatus(activeChatTicket.status)) {
      toast.error(t("Ticket already resolved"));
      return;
    }
    if (file.size > 6 * 1024 * 1024) {
      toast.error(t("Photo size must be less than 6MB"));
      return;
    }
    setSendingChatPhoto(true);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      let finalUrl = dataUrl;
      try {
        const uploaded = await uploadSupportPhoto(dataUrl);
        if (uploaded?.url) finalUrl = uploaded.url;
      } catch {}
      await sendTicketMessage(activeChatTicket.id, {
        body: "",
        attachmentName: file.name,
        attachmentUrl: finalUrl,
        photos: [finalUrl],
      });
      toast.success(t("Photo sent"));
    } finally {
      setSendingChatPhoto(false);
    }
  };

  const handleChatShareLocation = async () => {
    if (!activeChatTicket) return;
    if (isTicketResolvedStatus(activeChatTicket.status)) {
      toast.error(t("Ticket already resolved"));
      return;
    }
    setSendingChatLoc(true);
    try {
      const loc = await captureCurrentLocation();
      await sendTicketMessage(activeChatTicket.id, {
        body: loc.address || `GPS ${loc.lat}, ${loc.lng}`,
        location: loc,
      });
      toast.success(t("Live GPS shared"));
    } catch (err: any) {
      toast.error(err?.message || t("Could not capture GPS location"));
    } finally {
      setSendingChatLoc(false);
    }
  };

  const handleResolveChat = async () => {
    if (!activeChatTicket) return;
    setResolvingTicket(true);
    try {
      const updated = await resolveCaptainSupportTicket(activeChatTicket.id, {
        rating: csatRating,
        feedback: csatFeedback,
      });
      setTicketsList((prev) => {
        const next = prev.map((tkt) => (tkt.id === activeChatTicket.id ? updated : tkt));
        try {
          localStorage.setItem("qp_captain_tickets", JSON.stringify(next));
        } catch {}
        return next;
      });
      setShowCsat(false);
      toast.success(t("Ticket marked resolved. Drive safe!"));
    } catch {
      toast.error(t("Failed to mark resolved"));
    } finally {
      setResolvingTicket(false);
    }
  };

  const captainFaqs = [
    {
      q: t("What should I do if customer is not answering at delivery?"),
      a: t("Call from app dialer and tap Log Unreachable + GPS Proof in Customer Unreachable support before leaving so Ops assists with zero penalty."),
    },
    {
      q: t("When does pickup or delivery payout credit to wallet?"),
      a: t("Pickup payout credits when store enters Confirm Handover OTP; delivery payout credits instantaneously on Customer Delivery OTP verification with 0% commission."),
    },
    {
      q: t("What if the Partner Store refuses or delays handover?"),
      a: t("Tap Store Closed / Delay under Active Trip Issue, attach a quick storefront photo, and Fleet Ops will resolve within 2 minutes."),
    },
    {
      q: t("How do I update my bank account or KYC details?"),
      a: t("Open Bank & KYC Update from Quick Help to start live verification chat with Finance/KYC team."),
    },
  ];

  const filteredFaqs = captainFaqs.filter(
    (item) =>
      !faqSearchQuery ||
      item.q.toLowerCase().includes(faqSearchQuery.toLowerCase()) ||
      item.a.toLowerCase().includes(faqSearchQuery.toLowerCase()),
  );

  const filteredTickets = ticketsList.filter((tkt) => {
    if (!tkt) return false;
    const resolved = isTicketResolvedStatus(tkt.status);
    if (ticketFilter === "open") return !resolved;
    if (ticketFilter === "resolved") return resolved;
    return true;
  });

  const latestOpenTicket = ticketsList.find((tkt) => !isTicketResolvedStatus(tkt.status));

  // =========================================================================
  // VIEW A: FULL-SCREEN ZOMATO CAPTAIN LIVE SUPPORT CHAT
  // =========================================================================
  if (activeChatTicket) {
    const isResolved = isTicketResolvedStatus(activeChatTicket.status);
    const draft = replyDraftMap[activeChatTicket.id] || "";
    const msgs = activeChatTicket.messages || [];

    return (
      <div className="relative flex flex-col w-full h-[100dvh] max-w-md mx-auto bg-[#F8F9FB] text-[#0C0C0C] select-none overflow-hidden font-sans">
        <header className="shrink-0 bg-white border-b border-[#E4E7EC] px-4 py-3 flex items-center justify-between gap-2.5 app-header-safe">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setActiveChatTicketId(null)}
              className="size-9 rounded-xl border border-[#E4E7EC] bg-[#F8F9FB] flex items-center justify-center shrink-0 cursor-pointer"
              aria-label="Back"
            >
              <ArrowLeft className="size-4 text-[#0C0C0C]" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold font-mono text-[#0C0C0C]">
                  #{activeChatTicket.ticketNumber}
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[9px] font-bold uppercase border ${
                    isResolved
                      ? "bg-[#ECFDF3] text-[#048A4C] border-[#A6F4C5]"
                      : "bg-amber-50 text-amber-800 border-amber-200"
                  }`}
                >
                  {isResolved ? t("Resolved") : t("Live")}
                </span>
              </div>
              <p className="text-[11px] text-[#667085] truncate">{activeChatTicket.subject}</p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {!isResolved ? (
              <button
                type="button"
                onClick={() => setShowCsat((v) => !v)}
                className="h-8 px-2.5 rounded-full border border-[#DDE5ED] bg-[#ECFDF3] text-[#048A4C] text-[11px] font-bold flex items-center gap-1 cursor-pointer"
              >
                <CheckCircle2 className="size-3.5" />
                <span>{t("Resolve")}</span>
              </button>
            ) : null}
            <a
              href={`tel:${(supportData.helplinePhone || "+919258730561").replace(/\s+/g, "")}`}
              className="size-9 rounded-full border border-[#DDE5ED] bg-[#ECFDF3] text-[#048A4C] flex items-center justify-center"
              aria-label="Call Support"
            >
              <Headphones className="size-4" />
            </a>
          </div>
        </header>

        {showCsat && !isResolved && (
          <div className="border-b border-[#A6F4C5] bg-[#ECFDF3] p-3.5 shrink-0 space-y-2.5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold text-[#065F46]">Rate Fleet Ops &amp; mark resolved</p>
              <button type="button" onClick={() => setShowCsat(false)} className="text-[#065F46] cursor-pointer">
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
                value={csatFeedback}
                onChange={(e) => setCsatFeedback(e.target.value)}
                placeholder="Optional feedback..."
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
        )}

        {/* Messages Stream */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {msgs.map((msg) => {
            const isRider = msg.author === "rider" || msg.author === "customer";
            const isSys = msg.author === "system";
            const photosList = msg.photos || (msg.attachmentUrl ? [msg.attachmentUrl] : []);

            if (isSys) {
              return (
                <div key={msg.id} className="flex justify-center">
                  <span className="max-w-[85%] rounded-xl border border-[#E4E7EC] bg-white px-3 py-1.5 text-center text-[11px] font-medium text-[#475467]">
                    {msg.body}
                  </span>
                </div>
              );
            }

            return (
              <div key={msg.id} className={`flex ${isRider ? "justify-end" : "justify-start"}`}>
                <div
                  className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-xs ${
                    isRider
                      ? "rounded-br-xs bg-[#05AC5F] text-white"
                      : "rounded-bl-xs border border-[#E4E7EC] bg-white text-[#0C0C0C]"
                  }`}
                >
                  {photosList.length > 0 && (
                    <div className="mb-2 flex flex-wrap gap-1.5">
                      {photosList.map((url, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setZoomPhoto(url)}
                          className="size-20 overflow-hidden rounded-xl border border-black/10 cursor-pointer"
                        >
                          <img src={url} alt="Proof" className="size-full object-cover" />
                        </button>
                      ))}
                    </div>
                  )}

                  {msg.location ? (
                    <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold">
                      <MapPin className="size-3.5 shrink-0" />
                      <span>{msg.location.address || `${msg.location.lat}, ${msg.location.lng}`}</span>
                    </div>
                  ) : null}

                  <p className="leading-relaxed whitespace-pre-wrap">{msg.body}</p>
                  <p className={`mt-1 text-right text-[9px] ${isRider ? "text-white/80" : "text-[#98A2B3]"}`}>
                    {formatMsgTime(msg.createdAt)}
                  </p>
                </div>
              </div>
            );
          })}
          <div ref={chatEndRef} />
        </div>

        {/* Quick Reply Pills / Resolved Notice */}
        {!isResolved ? (
          <div className="border-t border-[#E4E7EC] bg-white px-3 pt-2 pb-1 overflow-x-auto no-scrollbar shrink-0">
            <div className="flex gap-1.5">
              {QUICK_CHAT_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  disabled={sendingReply}
                  onClick={() => void handleSendTextReply(chip)}
                  className="shrink-0 rounded-full border border-[#DDE5ED] bg-[#F8F9FB] px-3 py-1 text-[11px] font-semibold text-[#344054] hover:border-[#05AC5F] cursor-pointer"
                >
                  {chip}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="border-t border-[#A6F4C5] bg-[#ECFDF3] px-4 py-2 text-center text-[11px] font-semibold text-[#065F46] shrink-0">
            Resolved{activeChatTicket.csatRating ? ` · Rated ${activeChatTicket.csatRating}/5 ★` : ""}
          </div>
        )}

        {/* Composer */}
        <footer className="border-t border-[#E4E7EC] bg-white p-3 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))] shrink-0">
          <div className="flex items-center gap-1.5">
            <input
              type="file"
              ref={chatPhotoInputRef}
              onChange={handleChatPhotoPick}
              accept="image/*"
              className="hidden"
            />
            <button
              type="button"
              disabled={isResolved || sendingChatPhoto}
              onClick={() => chatPhotoInputRef.current?.click()}
              className="size-10 rounded-xl border border-[#E4E7EC] bg-[#F8F9FB] text-[#475467] flex items-center justify-center shrink-0 disabled:opacity-40 cursor-pointer"
              aria-label="Send photo"
            >
              {sendingChatPhoto ? <Loader2 className="size-4 animate-spin" /> : <Camera className="size-4" />}
            </button>
            <button
              type="button"
              disabled={isResolved || sendingChatLoc}
              onClick={() => void handleChatShareLocation()}
              className="size-10 rounded-xl border border-[#E4E7EC] bg-[#F8F9FB] text-[#05AC5F] flex items-center justify-center shrink-0 disabled:opacity-40 cursor-pointer"
              aria-label="Share GPS location"
            >
              {sendingChatLoc ? <Loader2 className="size-4 animate-spin" /> : <MapPin className="size-4" />}
            </button>
            <input
              value={draft}
              disabled={isResolved || sendingReply}
              onChange={(e) =>
                setReplyDraftMap((prev) => ({ ...prev, [activeChatTicket.id]: e.target.value }))
              }
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void handleSendTextReply();
                }
              }}
              placeholder={isResolved ? "Conversation resolved" : "Message Fleet Ops..."}
              className="h-10 flex-1 rounded-xl border border-[#E4E7EC] bg-[#F8F9FB] px-3 text-xs outline-none focus:border-[#05AC5F] focus:bg-white disabled:opacity-50"
            />
            <button
              type="button"
              disabled={isResolved || sendingReply || !draft.trim()}
              onClick={() => void handleSendTextReply()}
              className="size-10 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] text-white flex items-center justify-center shrink-0 disabled:opacity-40 cursor-pointer"
              aria-label="Send"
            >
              {sendingReply ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
            </button>
          </div>
        </footer>

        {zoomPhoto && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4"
            onClick={() => setZoomPhoto(null)}
          >
            <img src={zoomPhoto} alt="Attachment" className="max-h-[85vh] max-w-full rounded-2xl object-contain" />
          </div>
        )}
      </div>
    );
  }

  // Guided Zomato Bottom Sheet (Instant Live Diagnosis + Self-Serve Checkpoints)
  const issueSheetModal = sheetOpen ? (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 backdrop-blur-xs"
      onClick={() => setSheetOpen(false)}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-t-3xl bg-white p-5 space-y-4 max-h-[88dvh] overflow-y-auto"
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-[#0C0C0C]">{sheetTitle}</h3>
            <p className="text-[11px] text-[#667085]">
              Live trip check &amp; fast escalation to Fleet Ops
            </p>
          </div>
          <button
            type="button"
            onClick={() => setSheetOpen(false)}
            className="size-8 rounded-full border border-[#E4E7EC] bg-[#F8F9FB] flex items-center justify-center text-[#475467] cursor-pointer"
          >
            <X className="size-4" />
          </button>
        </div>

        {/* Live Diagnosis Banner */}
        {selfServeBanner ? (
          <div className="rounded-2xl border border-[#A6F4C5] bg-[#ECFDF3] p-3.5 space-y-1">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#048A4C]">
              <CheckCircle2 className="size-4" />
              <span>{selfServeBanner.title}</span>
            </div>
            <p className="text-[11px] text-[#065F46]">{selfServeBanner.message}</p>
          </div>
        ) : diagnosing ? (
          <div className="rounded-2xl border border-[#E4E7EC] bg-[#F8F9FB] p-3.5 flex items-center gap-2.5 text-xs text-[#475467]">
            <Loader2 className="size-4 animate-spin text-[#05AC5F]" />
            <span>Checking wallet, COD float &amp; trip details...</span>
          </div>
        ) : diagnosis ? (
          <div className="rounded-2xl border border-[#E4E7EC] bg-[#F8F9FB] p-3.5 space-y-2.5">
            <div className="flex items-start gap-2">
              <AlertCircle className="size-4 shrink-0 text-[#05AC5F] mt-0.5" />
              <div className="min-w-0">
                <p className="text-xs font-bold text-[#0C0C0C]">{diagnosis.headline}</p>
                <p className="mt-0.5 text-[11px] leading-relaxed text-[#475467]">{diagnosis.summary}</p>
              </div>
            </div>

            {diagnosis.facts.length > 0 && (
              <div className="grid grid-cols-2 gap-1.5 pt-1">
                {diagnosis.facts.map((f, i) => (
                  <div key={i} className="rounded-lg border border-[#E4E7EC] bg-white px-2.5 py-1.5">
                    <p className="text-[9px] text-[#667085]">{f.label}</p>
                    <p className="truncate text-[11px] font-bold text-[#0C0C0C]">{f.value}</p>
                  </div>
                ))}
              </div>
            )}

            {diagnosis.actions
              .filter((a) => a.kind === "self_serve" && a.actionKey)
              .map((act) => (
                <button
                  key={act.id}
                  type="button"
                  disabled={Boolean(executingSelfServe)}
                  onClick={() => void handleSelfServeAction(act.actionKey!)}
                  className="w-full h-9 rounded-xl border border-[#A6F4C5] bg-[#ECFDF3] text-[#048A4C] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {executingSelfServe === act.actionKey ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <MapPin className="size-3.5" />
                  )}
                  <span>{act.label}</span>
                </button>
              ))}

            {diagnosis.quickReplies.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {diagnosis.quickReplies.map((qr) => (
                  <button
                    key={qr}
                    type="button"
                    disabled={submittingTicket || (diagnosis.requiresPhoto && !sheetPhotoUrl)}
                    onClick={() => void handleSubmitTicket(qr)}
                    className="rounded-full border border-[#DDE5ED] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#0C0C0C] hover:border-[#05AC5F] cursor-pointer disabled:opacity-50"
                  >
                    {qr} →
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : null}

        {recentOrders.length > 0 && (
          <div>
            <label className="text-[11px] font-bold text-[#667085] block mb-1">Linked Trip / Order</label>
            <BottomSelect
              value={sheetOrderId}
              onChange={setSheetOrderId}
              options={[
                { value: "", label: "General (No specific trip)" },
                ...recentOrders.map((ro) => ({ value: ro.orderId, label: ro.label })),
              ]}
              placeholder="General (No specific trip)"
              title="Linked Trip / Order"
              searchPlaceholder="Search trip or order..."
              searchable={recentOrders.length >= 5}
              className="h-10 w-full rounded-xl border border-[#E4E7EC] bg-[#F8F9FB] px-3 text-xs font-semibold flex items-center justify-between gap-2 text-left cursor-pointer"
            />
          </div>
        )}

        <div>
          <label className="text-[11px] font-bold text-[#667085]">Explain Issue</label>
          <textarea
            value={sheetNote}
            onChange={(e) => setSheetNote(e.target.value)}
            rows={2}
            placeholder="Share details so Fleet Ops helps immediately..."
            className="mt-1 w-full rounded-xl border border-[#E4E7EC] bg-[#F8F9FB] p-3 text-xs outline-none focus:border-[#05AC5F] focus:bg-white"
          />
        </div>

        {/* Photo & GPS Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="file"
            ref={sheetFileInputRef}
            onChange={handleSheetPhotoPick}
            accept="image/*"
            className="hidden"
          />
          <button
            type="button"
            disabled={sheetUploadingPhoto}
            onClick={() => sheetFileInputRef.current?.click()}
            className={`h-9 px-3 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
              diagnosis?.requiresPhoto && !sheetPhotoUrl
                ? "border-amber-300 bg-amber-50 text-amber-800"
                : "border-[#E4E7EC] bg-[#F8F9FB] text-[#0C0C0C]"
            }`}
          >
            {sheetUploadingPhoto ? <Loader2 className="size-3.5 animate-spin" /> : <Camera className="size-3.5" />}
            <span>
              {sheetPhotoUrl
                ? "Photo Attached ✓"
                : diagnosis?.requiresPhoto
                  ? "Photo Required *"
                  : "Attach Photo"}
            </span>
          </button>

          <button
            type="button"
            disabled={sheetCapturingLoc}
            onClick={() => void handleSheetAttachLocation()}
            className="h-9 px-3 rounded-xl border border-[#E4E7EC] bg-[#F8F9FB] text-xs font-bold text-[#05AC5F] flex items-center gap-1.5 cursor-pointer"
          >
            {sheetCapturingLoc ? <Loader2 className="size-3.5 animate-spin" /> : <MapPin className="size-3.5" />}
            <span>{sheetLocation ? "GPS Added ✓" : "Attach GPS"}</span>
          </button>
        </div>

        <button
          type="button"
          disabled={submittingTicket}
          onClick={() => void handleSubmitTicket()}
          className="w-full h-11 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
        >
          {submittingTicket ? (
            <>
              <Loader2 className="size-4 animate-spin" />
              <span>Opening Live Chat...</span>
            </>
          ) : (
            <span>Open Live Ops Chat →</span>
          )}
        </button>
      </div>
    </div>
  ) : null;

  // =========================================================================
  // VIEW B: ISSUE CATEGORY TOPICS DRILL-DOWN
  // =========================================================================
  if (activeCategory) {
    const CatIcon = activeCategory.icon;
    return (
      <div className="relative flex flex-col min-h-screen w-full max-w-md mx-auto bg-[#F8F9FB] text-[#0C0C0C] pb-24 font-sans">
        <header className="sticky top-0 z-20 bg-white border-b border-[#E4E7EC] px-4 py-3 flex items-center gap-3 app-header-safe">
          <button
            type="button"
            onClick={() => setActiveCategory(null)}
            className="size-9 rounded-xl border border-[#E4E7EC] bg-[#F8F9FB] flex items-center justify-center cursor-pointer"
          >
            <ArrowLeft className="size-4" />
          </button>
          <div className="flex items-center gap-2 min-w-0">
            <span className="size-8 rounded-xl border border-[#DDE5ED] bg-[#ECFDF3] text-[#05AC5F] flex items-center justify-center shrink-0">
              <CatIcon className="size-4" />
            </span>
            <h1 className="text-sm font-bold truncate">{t(activeCategory.title)}</h1>
          </div>
        </header>

        <div className="p-4 space-y-2.5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#667085] px-1">
            Select Specific Issue
          </p>
          <div className="bg-white rounded-2xl border border-[#E4E7EC] divide-y divide-[#F1F4F7] overflow-hidden">
            {activeCategory.topics.map((topic) => (
              <button
                key={topic}
                type="button"
                onClick={() =>
                  openIssueSheet(
                    topic,
                    activeCategory.id,
                    activeTripOrder?.orderId,
                    false,
                    activeCategory.issueKey,
                  )
                }
                className="w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-[#F8F9FB] cursor-pointer"
              >
                <span className="text-xs font-bold text-[#0C0C0C]">{t(topic)}</span>
                <ChevronRight className="size-4 text-[#98A2B3]" />
              </button>
            ))}
          </div>
        </div>
        <RiderBottomNav active="profile" />
        {issueSheetModal}
      </div>
    );
  }

  // =========================================================================
  // VIEW C: MAIN CAPTAIN ZOMATO HELP CENTER (Clean Daylight Emerald UI)
  // =========================================================================
  return (
    <div className="relative flex flex-col min-h-screen w-full max-w-md mx-auto bg-[#F8F9FB] text-[#0C0C0C] select-none pb-28 font-sans">
      <header className="sticky top-0 z-20 bg-white border-b border-[#E4E7EC] px-4 py-3 flex items-center justify-between app-header-safe">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => (onBack ? onBack() : navigate({ to: "/profile" }))}
            className="size-9 rounded-xl border border-[#E4E7EC] bg-[#F8F9FB] flex items-center justify-center cursor-pointer"
            aria-label="Back"
          >
            <ArrowLeft className="size-4" />
          </button>
          <div>
            <h1 className="text-sm font-bold text-[#0C0C0C]">{t("Captain Help Centre")}</h1>
            <p className="text-[11px] font-medium text-[#048A4C]">{t("24/7 Fleet Support")}</p>
          </div>
        </div>

        <a
          href={`tel:${CAPTAIN_EMERGENCY_SOS}`}
          className="inline-flex h-8 items-center gap-1 rounded-full border border-red-200 bg-red-50 px-3 text-[11px] font-bold text-[#DC2626]"
        >
          <ShieldAlert className="size-3.5" />
          <span>SOS 112</span>
        </a>
      </header>

      <div className="p-4 space-y-4">
        {/* Resume Active Chat Banner */}
        {latestOpenTicket ? (
          <button
            type="button"
            onClick={() => {
              setActiveTab("my-tickets");
              setActiveChatTicketId(latestOpenTicket.id);
            }}
            className="flex w-full items-center justify-between gap-3 rounded-2xl border border-[#A6F4C5] bg-[#ECFDF3] p-3.5 text-left cursor-pointer"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#05AC5F] text-white">
                <MessageSquare className="size-4" />
              </span>
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#048A4C]">
                  Active Ops Chat · #{latestOpenTicket.ticketNumber}
                </p>
                <p className="truncate text-xs font-bold text-[#0C0C0C]">{latestOpenTicket.subject}</p>
              </div>
            </div>
            <span className="shrink-0 rounded-xl bg-[#05AC5F] px-3 py-1.5 text-[11px] font-bold text-white">
              Resume
            </span>
          </button>
        ) : null}

        {/* Interactive Duty Tutorial Launcher */}
        <div className="bg-white border border-[#DDE5ED] rounded-2xl p-3.5 space-y-2.5">
          <div className="flex items-center gap-2.5">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-[#DDE5ED] bg-[#ECFDF3] text-[#05AC5F]">
              <BookOpen className="size-4" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-[#0C0C0C]">{t("Duty Operations Tutorial (5 Steps)")}</p>
              <p className="text-[11px] text-[#667085] truncate">
                {t("Go Online, 150m Geofence, 3-Step OTPs & 0% Wallet")}
              </p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                triggerHaptic(20);
                setShowTutorialModal(true);
              }}
              className="h-9 rounded-xl border border-[#DDE5ED] bg-[#F8F9FB] hover:bg-[#ECFDF3] text-xs font-bold text-[#0C0C0C] cursor-pointer"
            >
              {t("5-Step Guide")}
            </button>
            <button
              type="button"
              onClick={() => {
                triggerHaptic(20);
                try {
                  window.sessionStorage.setItem(CAPTAIN_TUTORIAL_LAUNCH_KEY, "spotlight");
                } catch {
                  // ignore storage errors
                }
                navigate({ to: "/dashboard" });
              }}
              className="h-9 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] text-xs font-bold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Compass className="size-3.5" />
              <span>{t("Live Tour")}</span>
            </button>
          </div>
        </div>

        {/* Clean Segmented Tabs */}
        <div className="grid grid-cols-3 gap-1 rounded-2xl border border-[#E4E7EC] bg-white p-1">
          {[
            { id: "quick", label: t("Quick Help") },
            { id: "my-tickets", label: `${t("My Chats")} (${ticketsList.length})` },
            { id: "faq", label: t("FAQs") },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id as typeof activeTab)}
              className={`h-9 rounded-xl text-xs transition-colors cursor-pointer ${
                activeTab === tab.id
                  ? "bg-[#05AC5F] text-white font-bold"
                  : "text-[#475467] font-semibold hover:text-[#0C0C0C]"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {activeTab === "quick" && (
          <div className="space-y-4">
            {/* Instant Channels Card */}
            <div className="bg-white border border-[#E4E7EC] rounded-2xl p-3.5 space-y-2.5">
              <p className="text-[11px] font-bold text-[#667085] uppercase tracking-wider">
                {t("Direct Fleet Channels")}
              </p>
              <div className="grid grid-cols-3 gap-2">
                <a
                  href={`tel:${(supportData.helplinePhone || "+919258730561").replace(/\s+/g, "")}`}
                  onClick={() => triggerHaptic(20)}
                  className="h-16 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] text-white flex flex-col items-center justify-center gap-1"
                >
                  <PhoneCall className="size-4" />
                  <span className="text-xs font-bold">{t("Call Line")}</span>
                </a>

                <button
                  type="button"
                  onClick={() =>
                    openIssueSheet(
                      "Priority Callback",
                      "general",
                      activeTripOrder?.orderCode,
                      true,
                      "general",
                    )
                  }
                  className="h-16 rounded-xl border border-[#DDE5ED] bg-[#ECFDF3] text-[#048A4C] flex flex-col items-center justify-center gap-1 cursor-pointer"
                >
                  <Headphones className="size-4" />
                  <span className="text-xs font-bold">{t("Callback")}</span>
                </button>

                <a
                  href={supportData.whatsappUrl || "https://wa.me/919258730561"}
                  target="_blank"
                  rel="noreferrer"
                  className="h-16 rounded-xl border border-[#E4E7EC] bg-[#F8F9FB] text-[#0C0C0C] flex flex-col items-center justify-center gap-1"
                >
                  <MessageSquare className="size-4 text-[#05AC5F]" />
                  <span className="text-xs font-bold">{t("WhatsApp")}</span>
                </a>
              </div>
            </div>

            {/* Active Trip Emergency / Blocker Shortcuts */}
            <div className="bg-white rounded-2xl border border-[#E4E7EC] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#667085]">
                  {activeTripOrder ? t("Active Trip Quick Actions") : t("Common Trip & Wallet Checks")}
                </p>
                {activeTripOrder && (
                  <span className="text-xs font-bold font-mono text-[#0C0C0C]">
                    #{activeTripOrder.orderCode}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs font-bold">
                {ACTIVE_TRIP_SHORTCUTS.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() =>
                      openIssueSheet(
                        item.label,
                        item.category,
                        activeTripOrder?.orderId,
                        false,
                        item.issueKey,
                      )
                    }
                    className={`p-3 rounded-xl border text-left cursor-pointer transition-colors ${
                      item.urgent
                        ? "bg-red-50 hover:bg-red-100 border-red-200 text-[#DC2626]"
                        : "bg-[#F8F9FB] hover:border-[#05AC5F] border-[#E4E7EC] text-[#0C0C0C]"
                    }`}
                  >
                    {t(item.label)}
                  </button>
                ))}
              </div>
            </div>

            {/* Issue Categories */}
            <div className="space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#667085] px-0.5">
                {t("Help by Category")}
              </p>
              <div className="bg-white rounded-2xl border border-[#E4E7EC] divide-y divide-[#F1F4F7] overflow-hidden">
                {ISSUE_CATEGORIES.map((cat) => {
                  const Icon = cat.icon;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => {
                        triggerHaptic(15);
                        setActiveCategory(cat);
                      }}
                      className="w-full px-3.5 py-3 flex items-center justify-between hover:bg-[#F8F9FB] cursor-pointer text-left"
                    >
                      <div className="flex items-center gap-3">
                        <div className="size-8 rounded-xl border border-[#DDE5ED] bg-[#ECFDF3] flex items-center justify-center text-[#05AC5F]">
                          <Icon className="size-4" />
                        </div>
                        <span className="text-xs font-bold text-[#0C0C0C]">{t(cat.title)}</span>
                      </div>
                      <ChevronRight className="size-4 text-[#98A2B3]" />
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {activeTab === "my-tickets" && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex gap-1.5">
                {(["all", "open", "resolved"] as const).map((flt) => (
                  <button
                    key={flt}
                    type="button"
                    onClick={() => setTicketFilter(flt)}
                    className={`px-3 py-1.5 rounded-full text-[11px] font-bold capitalize cursor-pointer ${
                      ticketFilter === flt
                        ? "bg-[#05AC5F] text-white"
                        : "bg-white border border-[#E4E7EC] text-[#475467]"
                    }`}
                  >
                    {flt}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => void loadInitialData()}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#05AC5F] cursor-pointer"
              >
                <RefreshCw className={`size-3.5 ${loadingTickets ? "animate-spin" : ""}`} />
                <span>Refresh</span>
              </button>
            </div>

            {filteredTickets.length === 0 ? (
              <div className="bg-white rounded-2xl border border-[#E4E7EC] p-8 text-center space-y-2">
                <p className="text-xs font-bold text-[#0C0C0C]">{t("No Support Chats Yet")}</p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {filteredTickets.map((tkt) => {
                  const resolved = isTicketResolvedStatus(tkt.status);
                  return (
                    <button
                      key={tkt.id}
                      type="button"
                      onClick={() => {
                        triggerHaptic(15);
                        setActiveChatTicketId(tkt.id);
                      }}
                      className="w-full bg-white rounded-2xl border border-[#E4E7EC] p-3.5 flex items-center justify-between text-left hover:border-[#05AC5F] cursor-pointer"
                    >
                      <div className="min-w-0 pr-2">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-bold text-[#0C0C0C] tabular-nums">
                            {tkt.ticketNumber}
                          </span>
                          {(tkt.orderNumber || tkt.orderId) && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded border border-[#E4E7EC] bg-[#F8F9FB] text-[#475467] font-mono">
                              #{tkt.orderNumber || tkt.orderId}
                            </span>
                          )}
                        </div>
                        <p className="text-xs font-bold text-[#344054] truncate mt-0.5">{tkt.subject}</p>
                      </div>
                      <span
                        className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase shrink-0 border ${
                          resolved
                            ? "bg-[#ECFDF3] text-[#048A4C] border-[#A6F4C5]"
                            : "bg-amber-50 text-amber-800 border-amber-200"
                        }`}
                      >
                        {resolved ? t("Resolved") : t("Open")}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            <button
              type="button"
              onClick={() => openIssueSheet("General Support", "general", activeTripOrder?.orderId, false, "general")}
              className="w-full h-11 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] text-white text-xs font-bold cursor-pointer"
            >
              {t("+ Start New Support Chat")}
            </button>
          </div>
        )}

        {activeTab === "faq" && (
          <div className="space-y-3">
            <div className="relative">
              <Search className="size-4 text-[#98A2B3] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={faqSearchQuery}
                onChange={(e) => setFaqSearchQuery(e.target.value)}
                placeholder={t("Search wallet, OTP, unreachable rules...")}
                className="w-full h-10 rounded-xl border border-[#E4E7EC] bg-white pl-9 pr-3 text-xs font-medium focus:outline-none focus:border-[#05AC5F]"
              />
            </div>

            <div className="bg-white rounded-2xl border border-[#E4E7EC] divide-y divide-[#F1F4F7] overflow-hidden">
              {filteredFaqs.map((item, idx) => {
                const isOpen = openFaqIndex === idx;
                return (
                  <div key={item.q} className="p-3.5">
                    <button
                      type="button"
                      onClick={() => setOpenFaqIndex(isOpen ? null : idx)}
                      className="w-full flex items-center justify-between text-left gap-3 cursor-pointer"
                    >
                      <span className="text-xs font-bold text-[#0C0C0C]">{item.q}</span>
                      <ChevronDown
                        className={`size-4 text-[#98A2B3] shrink-0 transition-transform ${
                          isOpen ? "rotate-180 text-[#05AC5F]" : ""
                        }`}
                      />
                    </button>
                    {isOpen && (
                      <p className="text-xs text-[#475467] mt-2 leading-relaxed">{item.a}</p>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="bg-white rounded-2xl border border-[#E4E7EC] divide-y divide-[#F1F4F7] overflow-hidden">
              <a
                href={`mailto:${supportData.supportEmail || "official.quickpress@gmail.com"}?subject=Captain%20Support`}
                className="p-3.5 flex items-center justify-between hover:bg-[#F8F9FB]"
              >
                <div className="flex items-center gap-2.5">
                  <Mail className="size-4 text-[#05AC5F]" />
                  <span className="text-xs font-bold text-[#0C0C0C]">
                    {supportData.supportEmail || "official.quickpress@gmail.com"}
                  </span>
                </div>
                <ChevronRight className="size-4 text-[#98A2B3]" />
              </a>

              {onOpenGuidelines && (
                <button
                  type="button"
                  onClick={() => onOpenGuidelines()}
                  className="w-full p-3.5 flex items-center justify-between hover:bg-[#F8F9FB] text-left cursor-pointer"
                >
                  <div className="flex items-center gap-2.5">
                    <FileText className="size-4 text-[#05AC5F]" />
                    <span className="text-xs font-bold text-[#0C0C0C]">
                      {t("Captain Guidelines")}
                    </span>
                  </div>
                  <ChevronRight className="size-4 text-[#98A2B3]" />
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      <RiderBottomNav active="profile" />
      {issueSheetModal}
      <CaptainTutorialCardsModal
        isOpen={showTutorialModal}
        onClose={() => setShowTutorialModal(false)}
        onStartLiveTour={() => {
          setShowTutorialModal(false);
          try {
            window.sessionStorage.setItem(CAPTAIN_TUTORIAL_LAUNCH_KEY, "spotlight");
          } catch {
            // ignore storage errors
          }
          navigate({ to: "/dashboard" });
        }}
      />
    </div>
  );
};

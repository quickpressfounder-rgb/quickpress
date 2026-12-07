import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  Camera,
  ChevronDown,
  ChevronRight,
  FileText,
  Image as ImageIcon,
  Mail,
  MapPin,
  MessageSquare,
  Package,
  PhoneCall,
  Plus,
  RefreshCw,
  Search,
  Shield,
  ShoppingBag,
  Trash2,
  Wallet,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  CAPTAIN_EMERGENCY_SOS,
  createCaptainSupportTicket,
  fetchCaptainSupport,
  fetchCaptainSupportTicket,
  fetchCaptainSupportTickets,
  replyCaptainSupportTicket,
  uploadSupportPhoto,
  type CaptainSupportResponse,
  type CreateTicketPayload,
  type SupportTicket,
  type TicketLocation,
} from "../api/rider/rider-support-api";
import { fetchRiderHistory, fetchRiderOrders } from "../api/rider/rider-orders-api";
import { playSuccessChime, triggerHaptic } from "../lib/captain-audio";
import { useLanguage } from "../lib/i18n";
import { RiderBottomNav } from "../components/RiderBottomNav";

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
  title: string;
  icon: React.ComponentType<{ className?: string }>;
  topics: string[];
}

const ISSUE_CATEGORIES: IssueCategoryConfig[] = [
  {
    id: "payment",
    title: "Payout & Wallet",
    icon: Wallet,
    topics: [
      "Payout Not Credited",
      "Bank Transfer Failed",
      "COD Balance Mismatch",
      "Wrong Penalty / Deduction",
      "Tip Not Added",
    ],
  },
  {
    id: "trip",
    title: "Order & Trip",
    icon: Package,
    topics: [
      "Order Reassign / Cancel",
      "Pickup Delay at Store",
      "Wrong Drop Location",
      "Order Damaged / Missing",
    ],
  },
  {
    id: "vehicle-kyc",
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
    title: "Delivery Kit",
    icon: ShoppingBag,
    topics: ["Order T-Shirt / Bag", "ID Card Missing", "Zone / Shift Change"],
  },
  {
    id: "app-glitch",
    title: "App & GPS Issue",
    icon: MapPin,
    topics: ["Live GPS Stuck", "Order Ring Not Coming", "App Crash / Freezing"],
  },
];

const ACTIVE_TRIP_SHORTCUTS = [
  { label: "Customer Unreachable", category: "customer-issue", urgent: false },
  { label: "Store Closed / Delay", category: "store-partner", urgent: false },
  { label: "Wrong Address", category: "trip", urgent: false },
  { label: "Vehicle Breakdown", category: "trip", urgent: true },
] as const;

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
        resolve({
          lat,
          lng,
          address: `GPS ${lat.toFixed(4)}, ${lng.toFixed(4)}`,
        });
      },
      (err) => {
        reject(new Error(err?.message || "Please enable GPS location permission"));
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 15000 }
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
    initialOrderId ? { orderId: initialOrderId, orderCode: initialOrderId } : null
  );
  const [recentOrders, setRecentOrders] = useState<
    Array<{ orderId: string; displayId: string; label: string }>
  >([]);

  // Category drill-down screen state
  const [activeCategory, setActiveCategory] = useState<IssueCategoryConfig | null>(() => {
    if (!initialCategory) return null;
    return ISSUE_CATEGORIES.find((c) => c.id === initialCategory) || null;
  });

  // Quick Issue Sheet state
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
  const sheetFileInputRef = useRef<HTMLInputElement | null>(null);

  // My Tickets & Live Ticket Chat state
  const [ticketsList, setTicketsList] = useState<SupportTicket[]>(() => {
    try {
      if (typeof window !== "undefined") {
        const saved = localStorage.getItem("qp_captain_tickets");
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) return parsed;
        }
      }
    } catch { }
    return [];
  });
  const [loadingTickets, setLoadingTickets] = useState(false);
  const [ticketFilter, setTicketFilter] = useState<"all" | "open" | "resolved">("all");
  const [activeChatTicketId, setActiveChatTicketId] = useState<string | null>(null);
  const [replyDraftMap, setReplyDraftMap] = useState<Record<string, string>>({});
  const [sendingReply, setSendingReply] = useState(false);
  const [sendingChatPhoto, setSendingChatPhoto] = useState(false);
  const [sendingChatLoc, setSendingChatLoc] = useState(false);
  const chatPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  // FAQs state
  const [faqSearchQuery, setFaqSearchQuery] = useState("");
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);

  const persistTickets = useCallback((items: SupportTicket[]) => {
    setTicketsList(items);
    try {
      localStorage.setItem("qp_captain_tickets", JSON.stringify(items));
    } catch { }
  }, []);

  const loadInitialData = useCallback(async () => {
    fetchCaptainSupport()
      .then((res) => {
        if (res) setSupportData(res);
      })
      .catch(() => { });

    setLoadingTickets(true);
    fetchCaptainSupportTickets()
      .then((res) => {
        if (res && Array.isArray(res.items)) {
          persistTickets(res.items);
        } else if (Array.isArray(res)) {
          persistTickets(res);
        }
      })
      .catch(() => { })
      .finally(() => setLoadingTickets(false));

    fetchRiderOrders()
      .then((orders) => {
        const live = (orders || []).find((o: any) =>
          ACTIVE_ORDER_STATUSES.has(String(o?.status || "").toLowerCase())
        );
        if (live) {
          const liveAny = live as any;
          const oid = String(liveAny.orderId || liveAny.id || "");
          const code = String(liveAny.code || liveAny.orderNumber || oid || "");
          setActiveTripOrder({ orderId: oid || code, orderCode: code });
        }
      })
      .catch(() => { });

    fetchRiderHistory()
      .then((history) => {
        if (Array.isArray(history)) {
          const mapped = history.slice(0, 12).map((h: any) => ({
            orderId: String(h.id || h.orderId || ""),
            displayId: String(
              h.code || h.displayId || h.orderNumber || (h.id ? String(h.id).slice(-6).toUpperCase() : "ORD")
            ),
            label: `#${h.code || h.displayId || "ORD"} · ₹${Number(h.amount || h.captainEarnings || 0).toFixed(0)}`,
          }));
          setRecentOrders(mapped);
        }
      })
      .catch(() => { });
  }, [persistTickets]);

  useEffect(() => {
    loadInitialData();
  }, [loadInitialData]);

  // Open single ticket full thread on select + poll live every 5s while in chat
  const refreshActiveTicket = useCallback(
    async (ticketId: string) => {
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
            } catch { }
            return next;
          });
        }
      } catch { }
    },
    []
  );

  useEffect(() => {
    if (!activeChatTicketId) return;
    refreshActiveTicket(activeChatTicketId);
    const timer = window.setInterval(() => {
      refreshActiveTicket(activeChatTicketId);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [activeChatTicketId, refreshActiveTicket]);

  const activeChatTicket = useMemo(
    () => ticketsList.find((tkt) => tkt && tkt.id === activeChatTicketId) || null,
    [ticketsList, activeChatTicketId]
  );

  useEffect(() => {
    if (activeChatTicket) {
      chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [activeChatTicket?.messages?.length, activeChatTicketId]);

  const openIssueSheet = (
    title: string,
    category: string,
    orderCode?: string,
    withCallback = false
  ) => {
    triggerHaptic(15);
    setSheetTitle(title);
    setSheetCategory(category || "general");
    setSheetOrderId(orderCode || activeTripOrder?.orderId || initialOrderId || "");
    setSheetNote("");
    setSheetPhotoUrl(null);
    setSheetPhotoName(null);
    setSheetLocation(null);
    setSheetCallback(withCallback);
    setSheetOpen(true);
  };

  const closeIssueSheet = () => {
    setSheetOpen(false);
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
    setSheetPhotoName(file.name);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      setSheetPhotoUrl(dataUrl);
      const uploaded = await uploadSupportPhoto(dataUrl);
      if (uploaded?.url) {
        setSheetPhotoUrl(uploaded.url);
      }
      toast.success(t("Photo attached"));
    } catch {
      toast.success(t("Photo ready"));
    } finally {
      setSheetUploadingPhoto(false);
    }
  };

  const handleSheetCaptureLocation = async () => {
    if (sheetLocation) {
      setSheetLocation(null);
      return;
    }
    setSheetCapturingLoc(true);
    try {
      const loc = await captureCurrentLocation();
      setSheetLocation(loc);
      toast.success(t("GPS location attached"));
    } catch (err: any) {
      toast.error(err?.message || t("Could not capture GPS location"));
    } finally {
      setSheetCapturingLoc(false);
    }
  };

  const createTicketAndRoute = async (
    payload: CreateTicketPayload,
    openChatAfter: boolean
  ) => {
    setSubmittingTicket(true);
    triggerHaptic(25);
    try {
      const created = await createCaptainSupportTicket(payload);
      playSuccessChime();
      triggerHaptic(40);

      setTicketsList((prev) => {
        const next = [created, ...prev.filter((tkt) => tkt.id !== created.id)];
        try {
          localStorage.setItem("qp_captain_tickets", JSON.stringify(next));
        } catch { }
        return next;
      });

      setSheetOpen(false);
      setActiveCategory(null);
      setActiveTab("my-tickets");
      if (openChatAfter) {
        setActiveChatTicketId(created.id);
        toast.success(t("Live chat opened"));
      } else {
        setActiveChatTicketId(null);
        toast.success(
          t("Ticket {number} raised", { number: created.ticketNumber || "" })
        );
      }
    } catch (err: any) {
      toast.error(err?.message || t("Could not create support ticket"));
    } finally {
      setSubmittingTicket(false);
    }
  };

  const handleSheetSubmit = async (openLiveChat: boolean) => {
    const cleanNote = sheetNote.trim();
    const payload: CreateTicketPayload = {
      category: sheetCategory,
      subject: sheetTitle || t("Captain Support"),
      description: cleanNote || sheetTitle,
      orderId: sheetOrderId || null,
      attachmentName: sheetPhotoName,
      attachmentUrl: sheetPhotoUrl,
      photos: sheetPhotoUrl ? [sheetPhotoUrl] : [],
      location: sheetLocation,
      callbackRequested: sheetCallback,
      priority: sheetCategory === "trip" || sheetCategory === "customer-issue" ? "urgent" : "medium",
    };
    await createTicketAndRoute(payload, openLiveChat);
  };

  const handleStartCategoryChat = async (topic?: string) => {
    if (!activeCategory) return;
    const subject = topic ? `${activeCategory.title} · ${topic}` : activeCategory.title;
    await createTicketAndRoute(
      {
        category: activeCategory.id,
        subject,
        description: topic || activeCategory.title,
        orderId: activeTripOrder?.orderId || null,
        priority: activeCategory.id === "trip" ? "urgent" : "medium",
      },
      true
    );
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
    clearDraft = false
  ) => {
    setSendingReply(true);
    triggerHaptic(20);
    try {
      const updated = await replyCaptainSupportTicket(ticketId, payload);
      setTicketsList((prev) => {
        const next = prev.map((tkt) => (tkt.id === ticketId ? updated : tkt));
        try {
          localStorage.setItem("qp_captain_tickets", JSON.stringify(next));
        } catch { }
        return next;
      });
      if (clearDraft) {
        setReplyDraftMap((prev) => ({ ...prev, [ticketId]: "" }));
      }
    } catch (err: any) {
      if (err?.status === 409) {
        toast.error(t("This ticket has been resolved by Admin."));
        refreshActiveTicket(ticketId);
      } else {
        toast.error(err?.message || t("Failed to send message"));
      }
    } finally {
      setSendingReply(false);
    }
  };

  const handleChatPhotoPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !activeChatTicket) return;
    if (isTicketResolvedStatus(activeChatTicket.status)) {
      toast.error(t("Resolved by Admin"));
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
      } catch { }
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
      toast.error(t("Resolved by Admin"));
      return;
    }
    setSendingChatLoc(true);
    try {
      const loc = await captureCurrentLocation();
      await sendTicketMessage(activeChatTicket.id, {
        body: loc.address || `GPS ${loc.lat}, ${loc.lng}`,
        location: loc,
      });
      toast.success(t("Live location shared"));
    } catch (err: any) {
      toast.error(err?.message || t("Could not capture GPS location"));
    } finally {
      setSendingChatLoc(false);
    }
  };

  const captainFaqs = [
    {
      q: t("What should I do if the customer is not answering the call?"),
      a: t("Call 2-3 times from the app. If there is no answer, submit Customer Unreachable from Quick Help so Dispatch assists without penalty."),
    },
    {
      q: t("When does a support ticket close?"),
      a: t("Tickets stay open until an Admin resolves them. You can continue chatting, sharing photos, and sending your live GPS location while open."),
    },
    {
      q: t("How does the Zero Commission policy work?"),
      a: t("100% of your delivery fares and customer tips go directly to your wallet without commission deductions."),
    },
    {
      q: t("How do I update my bank account or KYC?"),
      a: t("Open Bank & KYC Update from Quick Help to start live support chat or raise a ticket with document photos."),
    },
    {
      q: t("What if the Partner Store refuses or delays handover?"),
      a: t("Tap Store Closed / Delay under Active Trip Issue or raise an Order & Trip ticket so Dispatch can coordinate immediately."),
    },
  ];

  const filteredFaqs = captainFaqs.filter(
    (item) =>
      !faqSearchQuery ||
      item.q.toLowerCase().includes(faqSearchQuery.toLowerCase()) ||
      item.a.toLowerCase().includes(faqSearchQuery.toLowerCase())
  );

  const filteredTickets = ticketsList.filter((tkt) => {
    if (!tkt) return false;
    const resolved = isTicketResolvedStatus(tkt.status);
    if (ticketFilter === "open") return !resolved;
    if (ticketFilter === "resolved") return resolved;
    return true;
  });

  // =========================================================================
  // VIEW A: FULL-SCREEN LIVE TICKET CHAT (TEXT + PHOTO + LOCATION + ADMIN LOCK)
  // =========================================================================
  if (activeChatTicket) {
    const isResolved = isTicketResolvedStatus(activeChatTicket.status);
    const draft = replyDraftMap[activeChatTicket.id] || "";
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
              className="w-8 h-8 -ml-1 rounded-xl hover:bg-zinc-100 text-zinc-900 flex items-center justify-center active:scale-95 transition cursor-pointer shrink-0"
              aria-label={t("Back")}
            >
              <ArrowLeft className="size-5 stroke-[2.2]" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h2 className="font-mono text-sm font-extrabold text-zinc-950 truncate">
                  {activeChatTicket.ticketNumber}
                </h2>
                {(activeChatTicket.orderNumber || activeChatTicket.orderId) && (
                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#E8F0FE] text-blue-900 shrink-0">
                    #{activeChatTicket.orderNumber || activeChatTicket.orderId}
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
            {isResolved ? t("Resolved") : t("Open")}
          </span>
        </header>

        <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5">
          {msgs.map((m) => {
            if (m.author === "system") {
              return (
                <div
                  key={m.id}
                  className="bg-white border border-zinc-200/80 rounded-xl px-3 py-2 text-center text-[11px] font-medium text-zinc-600"
                >
                  <p>{m.body}</p>
                </div>
              );
            }

            const isCap = m.author === "rider" || m.author === "customer";
            const imgUrl = m.attachmentUrl || (m.photos && m.photos[0]) || null;
            const loc = m.location || null;

            return (
              <div key={m.id} className={`flex ${isCap ? "justify-end" : "justify-start"}`}>
                <div
                  className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-xs space-y-1.5 ${
                    isCap
                      ? "bg-zinc-950 text-white rounded-br-xs"
                      : "bg-white border border-zinc-200/80 text-zinc-900 rounded-bl-xs"
                  }`}
                >
                  {!isCap && (
                    <p className="text-[10px] font-extrabold text-blue-700">
                      {m.authorName || t("Support Team")}
                    </p>
                  )}

                  {imgUrl && (
                    <a
                      href={imgUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="block overflow-hidden rounded-xl border border-zinc-700/30"
                    >
                      <img
                        src={imgUrl}
                        alt={m.attachmentName || t("Photo")}
                        className="w-48 max-h-40 object-cover"
                      />
                    </a>
                  )}

                  {loc && (
                    <a
                      href={`https://www.google.com/maps?q=${loc.lat},${loc.lng}`}
                      target="_blank"
                      rel="noreferrer"
                      className={`block rounded-xl p-2.5 space-y-1 ${
                        isCap
                          ? "bg-zinc-900 border border-zinc-800"
                          : "bg-[#F8F9FA] border border-zinc-200"
                      }`}
                    >
                      <p className="text-[11px] font-extrabold">{t("Live Location Shared")}</p>
                      <p className="text-[10px] opacity-80">
                        {loc.address || `${loc.lat.toFixed(4)}, ${loc.lng.toFixed(4)}`}
                      </p>
                      <p
                        className={`text-[10px] font-bold underline ${
                          isCap ? "text-emerald-400" : "text-blue-700"
                        }`}
                      >
                        {t("Open in Maps")}
                      </p>
                    </a>
                  )}

                  {m.body && !loc && <p className="leading-relaxed break-words">{m.body}</p>}

                  <p
                    className={`font-mono text-[10px] tabular-nums ${
                      isCap ? "text-zinc-400 text-right" : "text-zinc-400"
                    }`}
                  >
                    {formatMsgTime(m.createdAt)}
                  </p>
                </div>
              </div>
            );
          })}
          <div ref={chatEndRef} />
        </div>

        <input
          ref={chatPhotoInputRef}
          type="file"
          accept="image/*"
          onChange={handleChatPhotoPick}
          className="hidden"
        />

        {isResolved ? (
          <div
            className="bg-emerald-50 border-t border-emerald-200 px-4 py-3 text-center shrink-0"
            style={{ paddingBottom: "max(env(safe-area-inset-bottom, 0px) + 12px, 16px)" }}
          >
            <p className="text-xs font-extrabold text-emerald-800">{t("Resolved by Admin")}</p>
          </div>
        ) : (
          <div
            className="bg-white border-t border-zinc-200/80 p-3 space-y-2 shrink-0"
            style={{ paddingBottom: "max(env(safe-area-inset-bottom, 0px) + 12px, 16px)" }}
          >
            <div className="flex items-center justify-between text-[10px] font-bold text-zinc-400 px-0.5">
              <span>{t("Ticket open until Admin resolves")}</span>
              <button
                type="button"
                disabled={sendingReply}
                onClick={() =>
                  sendTicketMessage(activeChatTicket.id, {
                    body: t("Please call me back regarding this ticket."),
                  })
                }
                className="text-blue-700 font-extrabold cursor-pointer"
              >
                {t("Request Callback")}
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const text = draft.trim();
                if (!text || sendingReply) return;
                sendTicketMessage(activeChatTicket.id, { body: text }, true);
              }}
              className="flex items-center gap-2"
            >
              <button
                type="button"
                disabled={sendingChatPhoto || sendingReply}
                onClick={() => chatPhotoInputRef.current?.click()}
                aria-label={t("Attach Photo")}
                className="w-10 h-10 rounded-xl border border-zinc-200 bg-[#F8F9FA] hover:bg-zinc-100 flex items-center justify-center text-zinc-700 cursor-pointer shrink-0"
              >
                {sendingChatPhoto ? (
                  <RefreshCw className="size-4 animate-spin" />
                ) : (
                  <ImageIcon className="size-4" />
                )}
              </button>

              <button
                type="button"
                disabled={sendingChatLoc || sendingReply}
                onClick={handleChatShareLocation}
                aria-label={t("Share Location")}
                className="w-10 h-10 rounded-xl border border-zinc-200 bg-[#F8F9FA] hover:bg-zinc-100 flex items-center justify-center text-zinc-700 cursor-pointer shrink-0"
              >
                {sendingChatLoc ? (
                  <RefreshCw className="size-4 animate-spin" />
                ) : (
                  <MapPin className="size-4" />
                )}
              </button>

              <input
                type="text"
                value={draft}
                onChange={(e) =>
                  setReplyDraftMap((prev) => ({
                    ...prev,
                    [activeChatTicket.id]: e.target.value,
                  }))
                }
                placeholder={t("Type message...")}
                className="flex-1 h-10 px-3 rounded-xl bg-[#F8F9FA] border border-zinc-200 text-xs text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-950 font-medium min-w-0"
              />

              <button
                type="submit"
                disabled={sendingReply || !draft.trim()}
                className="h-10 px-3.5 rounded-xl bg-zinc-950 hover:bg-zinc-800 disabled:opacity-40 text-white font-extrabold text-xs cursor-pointer shrink-0"
              >
                {t("Send")}
              </button>
            </form>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // ISSUE SHEET MODAL RENDERER (Shared across Quick Help, Category & My Tickets)
  // =========================================================================
  const issueSheetModal = sheetOpen ? (
    <div
      onClick={closeIssueSheet}
      className="fixed inset-0 z-50 bg-black/45 flex items-end justify-center"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-white rounded-t-[28px] p-5 space-y-3.5 shadow-2xl"
        style={{ paddingBottom: "max(env(safe-area-inset-bottom, 0px) + 18px, 24px)" }}
      >
        <div className="flex items-center justify-between border-b border-zinc-100 pb-2.5">
          <h2 className="text-base font-extrabold text-zinc-950 truncate pr-2">
            {t(sheetTitle)}
          </h2>
          <button
            type="button"
            onClick={closeIssueSheet}
            aria-label={t("Close")}
            className="w-8 h-8 rounded-full bg-zinc-100 flex items-center justify-center text-zinc-600 cursor-pointer shrink-0"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="space-y-2.5">
          {(activeTripOrder || recentOrders.length > 0) && (
            <select
              value={sheetOrderId}
              onChange={(e) => setSheetOrderId(e.target.value)}
              className="w-full h-10 px-3 rounded-xl bg-[#F8F9FA] border border-zinc-200 text-xs font-bold text-zinc-900 focus:outline-none focus:border-zinc-950"
            >
              <option value="">{t("No Order Selected (General)")}</option>
              {activeTripOrder && (
                <option value={activeTripOrder.orderId}>
                  #{activeTripOrder.orderCode} ({t("Active Trip")})
                </option>
              )}
              {recentOrders.map((ord) => (
                <option key={ord.orderId} value={ord.displayId}>
                  {ord.label}
                </option>
              ))}
            </select>
          )}

          <textarea
            rows={3}
            value={sheetNote}
            onChange={(e) => setSheetNote(e.target.value)}
            placeholder={t("Add short note (optional)...")}
            className="w-full rounded-xl border border-zinc-200 bg-[#F8F9FA] p-3 text-xs font-medium text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-950 resize-none"
          />

          <input
            ref={sheetFileInputRef}
            type="file"
            accept="image/*"
            onChange={handleSheetPhotoPick}
            className="hidden"
          />

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => sheetFileInputRef.current?.click()}
              disabled={sheetUploadingPhoto}
              className={`h-10 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                sheetPhotoUrl
                  ? "border-emerald-500 bg-emerald-50 text-emerald-800"
                  : "border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-700"
              }`}
            >
              {sheetUploadingPhoto ? (
                <RefreshCw className="size-3.5 animate-spin" />
              ) : (
                <Camera className="size-3.5" />
              )}
              <span className="truncate">
                {sheetPhotoUrl ? t("Photo Attached") : t("Attach Photo")}
              </span>
            </button>

            <button
              type="button"
              onClick={handleSheetCaptureLocation}
              disabled={sheetCapturingLoc}
              className={`h-10 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                sheetLocation
                  ? "border-emerald-500 bg-emerald-50 text-emerald-800"
                  : "border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-700"
              }`}
            >
              {sheetCapturingLoc ? (
                <RefreshCw className="size-3.5 animate-spin" />
              ) : (
                <MapPin className="size-3.5" />
              )}
              <span className="truncate">
                {sheetLocation ? t("Location Ready") : t("Share Location")}
              </span>
            </button>
          </div>

          {sheetPhotoUrl && (
            <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#F8F9FA] border border-zinc-200">
              <div className="flex items-center gap-2.5 min-w-0">
                <img
                  src={sheetPhotoUrl}
                  alt={t("Attachment")}
                  className="size-9 rounded-lg object-cover border border-zinc-200 shrink-0"
                />
                <span className="text-[11px] font-bold text-zinc-800 truncate">
                  {sheetPhotoName || "photo.jpg"}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSheetPhotoUrl(null);
                  setSheetPhotoName(null);
                }}
                aria-label={t("Remove")}
                className="p-1 text-zinc-500 hover:text-rose-600 cursor-pointer"
              >
                <Trash2 className="size-3.5" />
              </button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <button
            type="button"
            disabled={submittingTicket}
            onClick={() => handleSheetSubmit(false)}
            className="h-12 rounded-2xl bg-zinc-950 hover:bg-zinc-800 disabled:opacity-50 text-white text-xs font-extrabold cursor-pointer"
          >
            {submittingTicket ? t("Please wait...") : t("Raise Ticket")}
          </button>
          <button
            type="button"
            disabled={submittingTicket}
            onClick={() => handleSheetSubmit(true)}
            className="h-12 rounded-2xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-extrabold cursor-pointer"
          >
            {t("Open Live Chat")}
          </button>
        </div>
      </div>
    </div>
  ) : null;

  // =========================================================================
  // VIEW B: UPGRADED ISSUE CATEGORY SCREEN (TOPICS + OPEN CHAT + RAISE TICKET)
  // =========================================================================
  if (activeCategory) {
    return (
      <div className="relative flex flex-col w-full h-[100dvh] max-w-md mx-auto bg-[#F8F9FA] text-zinc-900 select-none overflow-hidden font-sans">
        <header
          className="sticky top-0 z-30 bg-white border-b border-zinc-200/70 px-4 pb-3 flex items-center justify-between shrink-0"
          style={{ paddingTop: "max(calc(env(safe-area-inset-top, 0px) + 12px), 48px)" }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => {
                triggerHaptic(15);
                setActiveCategory(null);
              }}
              className="w-8 h-8 -ml-1 rounded-xl hover:bg-zinc-100 text-zinc-900 flex items-center justify-center cursor-pointer shrink-0"
              aria-label={t("Back")}
            >
              <ArrowLeft className="size-5 stroke-[2.2]" />
            </button>
            <h2 className="text-[16px] font-extrabold text-zinc-950 truncate">
              {t(activeCategory.title)}
            </h2>
          </div>

          <button
            type="button"
            disabled={submittingTicket}
            onClick={() => handleStartCategoryChat()}
            className="px-3 py-1.5 rounded-full bg-zinc-950 text-white text-[11px] font-extrabold cursor-pointer shrink-0"
          >
            {t("Live Chat")}
          </button>
        </header>

        <div
          className="flex-1 overflow-y-auto p-4 space-y-3.5"
          style={{ paddingBottom: "max(env(safe-area-inset-bottom, 0px) + 84px, 100px)" }}
        >
          <div className="bg-[#E8F0FE] border border-[#D2E3FC] rounded-2xl p-3 grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={submittingTicket}
              onClick={() => handleStartCategoryChat()}
              className="h-12 rounded-xl bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-extrabold flex items-center justify-center gap-2 cursor-pointer"
            >
              <MessageSquare className="size-4" />
              <span>{t("Open Chat")}</span>
            </button>

            <button
              type="button"
              onClick={() => openIssueSheet(activeCategory.title, activeCategory.id)}
              className="h-12 rounded-xl bg-white hover:bg-zinc-50 border border-[#D2E3FC] text-zinc-950 text-xs font-extrabold flex items-center justify-center gap-2 cursor-pointer"
            >
              <Plus className="size-4" />
              <span>{t("Raise Ticket")}</span>
            </button>
          </div>

          <div className="space-y-2">
            <p className="text-[11px] font-extrabold uppercase tracking-wider text-zinc-400 px-0.5">
              {t("Select Issue")}
            </p>
            <div className="bg-white rounded-2xl border border-zinc-200/80 divide-y divide-zinc-100 overflow-hidden">
              {activeCategory.topics.map((topic) => (
                <div
                  key={topic}
                  className="p-3.5 flex items-center justify-between gap-2"
                >
                  <span className="text-xs font-extrabold text-zinc-900 min-w-0 truncate">
                    {t(topic)}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={submittingTicket}
                      onClick={() => handleStartCategoryChat(topic)}
                      className="px-2.5 py-1.5 rounded-lg bg-zinc-950 text-white text-[11px] font-extrabold cursor-pointer"
                    >
                      {t("Chat")}
                    </button>
                    <button
                      type="button"
                      onClick={() => openIssueSheet(topic, activeCategory.id)}
                      className="px-2.5 py-1.5 rounded-lg border border-zinc-200 bg-[#F8F9FA] text-zinc-800 text-[11px] font-extrabold cursor-pointer"
                    >
                      {t("Ticket")}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <RiderBottomNav active="profile" />
        {issueSheetModal}
      </div>
    );
  }

  // =========================================================================
  // VIEW C: MAIN HELP CENTER (QUICK HELP | MY TICKETS | FAQS)
  // =========================================================================
  return (
    <div className="relative flex flex-col w-full h-[100dvh] max-w-md mx-auto bg-[#F8F9FA] text-zinc-900 select-none overflow-hidden font-sans">
      <header
        className="sticky top-0 z-30 bg-white border-b border-zinc-200/70 shrink-0"
        style={{ paddingTop: "max(calc(env(safe-area-inset-top, 0px) + 12px), 48px)" }}
      >
        <div className="px-4 pb-3 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                triggerHaptic(15);
                if (onBack) onBack();
                else if (window.history.length > 1) window.history.back();
                else navigate({ to: "/dashboard" });
              }}
              className="w-8 h-8 -ml-1 rounded-xl hover:bg-zinc-100 text-zinc-900 flex items-center justify-center cursor-pointer"
              aria-label={t("Back")}
            >
              <ArrowLeft className="size-5 stroke-[2.2]" />
            </button>
            <h1 className="text-[18px] font-extrabold tracking-tight text-zinc-950">
              {t("Help Center")}
            </h1>
          </div>

          <div className="flex items-center gap-1.5">
            <a
              href={`tel:${supportData.emergencySosNumber || "112"}`}
              onClick={(e) => {
                triggerHaptic(35);
                if (!window.confirm(t("Call 112 Emergency SOS?"))) {
                  e.preventDefault();
                }
              }}
              className="px-3 py-1.5 rounded-full bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold"
            >
              {t("SOS 112")}
            </a>

            <button
              type="button"
              onClick={() => {
                triggerHaptic(15);
                loadInitialData();
                toast.success(t("Synced"));
              }}
              disabled={loadingTickets}
              aria-label={t("Refresh")}
              className="p-2 rounded-xl hover:bg-zinc-100 text-zinc-900 cursor-pointer"
            >
              <RefreshCw
                className={`size-4 ${loadingTickets ? "animate-spin text-emerald-600" : ""}`}
              />
            </button>
          </div>
        </div>

        <div className="px-4 pb-2.5 grid grid-cols-3 gap-1.5 text-xs font-extrabold">
          {[
            { id: "quick", label: t("Quick Help") },
            { id: "my-tickets", label: `${t("My Tickets")} (${ticketsList.length})` },
            { id: "faq", label: t("FAQs") },
          ].map((tab) => {
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  triggerHaptic(15);
                  setActiveTab(tab.id as "quick" | "my-tickets" | "faq");
                }}
                className={`py-2 rounded-xl truncate transition cursor-pointer ${
                  selected
                    ? "bg-zinc-950 text-white"
                    : "bg-zinc-100 text-zinc-600 hover:text-zinc-900"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </header>

      <div
        className="flex-1 overflow-y-auto p-4 space-y-3.5"
        style={{ paddingBottom: "max(env(safe-area-inset-bottom, 0px) + 84px, 100px)" }}
      >
        {activeTab === "quick" && (
          <>
            {/* Instant Support Card */}
            <div className="bg-[#E8F0FE] border border-[#D2E3FC] rounded-3xl p-3.5 space-y-2.5">
              <p className="text-[11px] font-extrabold text-blue-900/75 uppercase tracking-wider px-0.5">
                {t("Instant Support")}
              </p>
              <div className="grid grid-cols-3 gap-2">
                <a
                  href={`tel:${(supportData.helplinePhone || "+919258730561").replace(/\s+/g, "")}`}
                  onClick={() => triggerHaptic(25)}
                  className="h-16 rounded-2xl bg-zinc-950 hover:bg-zinc-800 text-white flex flex-col items-center justify-center gap-1"
                >
                  <PhoneCall className="size-4" />
                  <span className="text-xs font-extrabold">{t("Call")}</span>
                </a>

                <button
                  type="button"
                  onClick={() =>
                    openIssueSheet("Priority Support Callback", "general", activeTripOrder?.orderCode, true)
                  }
                  className="h-16 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white flex flex-col items-center justify-center gap-1 cursor-pointer"
                >
                  <PhoneCall className="size-4" />
                  <span className="text-xs font-extrabold">{t("Callback")}</span>
                </button>

                <a
                  href={supportData.whatsappUrl || "https://wa.me/919258730561"}
                  target="_blank"
                  rel="noreferrer"
                  className="h-16 rounded-2xl bg-white hover:bg-zinc-50 border border-[#D2E3FC] text-zinc-950 flex flex-col items-center justify-center gap-1"
                >
                  <MessageSquare className="size-4" />
                  <span className="text-xs font-extrabold">{t("WhatsApp")}</span>
                </a>
              </div>
            </div>

            {/* Active Trip Issue Card (shown cleanly when active order exists) */}
            {activeTripOrder && (
              <div className="bg-white rounded-2xl border border-zinc-200/80 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <p className="text-[11px] font-extrabold uppercase tracking-wider text-zinc-500">
                    {t("Active Trip Issue")}
                  </p>
                  <span className="text-xs font-extrabold text-zinc-950 tabular-nums">
                    #{activeTripOrder.orderCode}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs font-extrabold">
                  {ACTIVE_TRIP_SHORTCUTS.map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      onClick={() =>
                        openIssueSheet(item.label, item.category, activeTripOrder.orderId)
                      }
                      className={`p-2.5 rounded-xl border text-left cursor-pointer ${
                        item.urgent
                          ? "bg-rose-50 hover:bg-rose-100 border-rose-200 text-rose-700"
                          : "bg-[#F8F9FA] hover:bg-zinc-100 border-zinc-200/80 text-zinc-900"
                      }`}
                    >
                      {t(item.label)}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Clean Issue Categories */}
            <div className="space-y-2">
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-zinc-400 px-0.5">
                {t("Select Issue Category")}
              </p>
              <div className="bg-white rounded-2xl border border-zinc-200/80 divide-y divide-zinc-100 overflow-hidden">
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
                      className="w-full px-3.5 py-3 flex items-center justify-between hover:bg-zinc-50 cursor-pointer text-left"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-xl bg-zinc-100 flex items-center justify-center text-zinc-800">
                          <Icon className="size-4" />
                        </div>
                        <span className="text-xs font-extrabold text-zinc-950">
                          {t(cat.title)}
                        </span>
                      </div>
                      <ChevronRight className="size-4 text-zinc-400" />
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        )}

        {activeTab === "my-tickets" && (
          <div className="space-y-3">
            <div className="flex items-center gap-1.5 text-[11px] font-extrabold">
              {[
                { id: "all", label: t("All") },
                { id: "open", label: t("Open") },
                { id: "resolved", label: t("Resolved") },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => {
                    triggerHaptic(15);
                    setTicketFilter(f.id as "all" | "open" | "resolved");
                  }}
                  className={`px-3 py-1.5 rounded-full cursor-pointer transition ${
                    ticketFilter === f.id
                      ? "bg-zinc-950 text-white"
                      : "bg-white border border-zinc-200 text-zinc-600"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            {filteredTickets.length === 0 ? (
              <div className="bg-white rounded-2xl border border-zinc-200/80 p-8 text-center space-y-2">
                <p className="text-xs font-extrabold text-zinc-900">{t("No Tickets")}</p>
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
                      className="w-full bg-white rounded-2xl border border-zinc-200/80 p-3.5 flex items-center justify-between text-left hover:bg-zinc-50 cursor-pointer"
                    >
                      <div className="min-w-0 pr-2">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-extrabold text-zinc-950 tabular-nums">
                            {tkt.ticketNumber}
                          </span>
                          {(tkt.orderNumber || tkt.orderId) && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#E8F0FE] text-blue-800 tabular-nums">
                              #{tkt.orderNumber || tkt.orderId}
                            </span>
                          )}
                        </div>
                        <p className="text-xs font-bold text-zinc-700 truncate mt-0.5">
                          {tkt.subject}
                        </p>
                      </div>

                      <span
                        className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold uppercase shrink-0 border ${
                          resolved
                            ? "bg-emerald-50 text-emerald-700 border-emerald-200"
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
              onClick={() => openIssueSheet("General Support", "general")}
              className="w-full h-11 rounded-2xl bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-extrabold cursor-pointer"
            >
              {t("+ New Ticket")}
            </button>
          </div>
        )}

        {activeTab === "faq" && (
          <div className="space-y-3">
            <div className="relative">
              <Search className="size-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={faqSearchQuery}
                onChange={(e) => setFaqSearchQuery(e.target.value)}
                placeholder={t("Search help topics...")}
                className="w-full h-10 rounded-xl border border-zinc-200 bg-white pl-9 pr-3 text-xs font-semibold focus:outline-none focus:border-zinc-950"
              />
            </div>

            <div className="bg-white rounded-2xl border border-zinc-200/80 divide-y divide-zinc-100 overflow-hidden">
              {filteredFaqs.map((item, idx) => {
                const isOpen = openFaqIndex === idx;
                return (
                  <div key={item.q} className="p-3.5">
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic(15);
                        setOpenFaqIndex(isOpen ? null : idx);
                      }}
                      className="w-full flex items-center justify-between text-left gap-3 cursor-pointer"
                    >
                      <span className="text-xs font-extrabold text-zinc-950">{item.q}</span>
                      <ChevronDown
                        className={`size-4 text-zinc-400 shrink-0 transition-transform ${
                          isOpen ? "rotate-180 text-zinc-950" : ""
                        }`}
                      />
                    </button>
                    {isOpen && (
                      <p className="text-xs text-zinc-600 mt-2 leading-relaxed">{item.a}</p>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="bg-white rounded-2xl border border-zinc-200/80 divide-y divide-zinc-100 overflow-hidden">
              <a
                href={`mailto:${supportData.supportEmail || "official.quickpress@gmail.com"}?subject=Captain%20Support%20Request`}
                className="p-3.5 flex items-center justify-between hover:bg-zinc-50"
              >
                <div className="flex items-center gap-2.5">
                  <Mail className="size-4 text-zinc-700" />
                  <span className="text-xs font-extrabold text-zinc-950">
                    {supportData.supportEmail || "official.quickpress@gmail.com"}
                  </span>
                </div>
                <ChevronRight className="size-4 text-zinc-400" />
              </a>

              {onOpenGuidelines && (
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(15);
                    onOpenGuidelines();
                  }}
                  className="w-full p-3.5 flex items-center justify-between hover:bg-zinc-50 text-left cursor-pointer"
                >
                  <div className="flex items-center gap-2.5">
                    <FileText className="size-4 text-zinc-700" />
                    <span className="text-xs font-extrabold text-zinc-950">
                      {t("Captain Guidelines")}
                    </span>
                  </div>
                  <ChevronRight className="size-4 text-zinc-400" />
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      <RiderBottomNav active="profile" />
      {issueSheetModal}
    </div>
  );
};

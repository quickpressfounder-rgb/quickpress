import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  ArrowRight,
  Bike,
  ChevronDown,
  ChevronRight,
  HelpCircle,
  LifeBuoy,
  Mail,
  MessageSquare,
  Package,
  PhoneCall,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  Shirt,
  Store,
  Wallet,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { PartnerLayout } from "../components/layout/PartnerLayout";
import { useLanguage } from "../lib/i18n";
import { partnerRoutes } from "../navigation/partner-routes";
import { usePartnerOrders } from "../context/PartnerOrdersContext";
import {
  createPartnerTicket,
  fetchPartnerTickets,
  ORDER_HELP_TOPICS,
  type OrderHelpTopic,
  type SupportTicket,
  type TicketCategory,
  type TicketPriority,
} from "../api/partner/partner-help-api";

const FAQ_ITEMS = [
  {
    q: "How does the store payout settlement work?",
    a: "All completed orders delivered to customers are aggregated and settled automatically in 7-day weekly automated cycles into your registered bank account via direct IMPS/NEFT bank transfer with itemized GST, commission, and statutory tax reconciliation.",
  },
  {
    q: "What should I do if a customer is unreachable during doorstep delivery?",
    a: "The delivery captain must wait a mandatory 10 minutes at the customer's address and attempt at least 2 phone calls via the secure caller relay. If still unreachable, the captain returns the clean clothes safely to your store hub.",
  },
  {
    q: "How do I hand over packed clothes to the arriving Delivery Captain?",
    a: "When garments are cleaned and packed, click 'Mark Ready' in your order details. When the Delivery Captain arrives at your store, ask them for their 4-digit Dispatch Code shown on their screen. Enter it in your console to verify custody transfer.",
  },
  {
    q: "What if garments received in the bag do not match the customer's booking checklist?",
    a: "Immediately pause washing for that bag. Go to the Order-Wise Help tab in this Help Centre, select the order, and choose 'Garment Count / Item Discrepancy'. Take a quick photo of the contents. Our merchant support team will mediate with the customer.",
  },
  {
    q: "Can I temporarily pause incoming orders during peak wash rush?",
    a: "Yes. From your top navigation bar or Outlet info page, toggle your store status from 'Online' to 'Offline' or use the Capacity Pause feature. Existing orders in progress will remain active, but new customer bookings will pause until you turn online again.",
  },
  {
    q: "How do I request branded QuickPress packaging bags, garment covers, and tags?",
    a: "Raise a support ticket under 'Store Operations & Packaging Supplies' or message our Partner Supplies desk via WhatsApp. Packaging bundles are dispatched to your store within 24 hours.",
  },
];

export function PartnerHelpScreen() {
  const { t, formatLocaleDate } = useLanguage();
  const navigate = useNavigate();
  const { orders } = usePartnerOrders();

  const [activeTab, setActiveTab] = useState<"order_help" | "general_help" | "tickets" | "faqs">("order_help");
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [loadingTickets, setLoadingTickets] = useState(false);

  // Order-wise help state
  const [selectedOrderCode, setSelectedOrderCode] = useState<string>("");

  // Support Ticket Modal state
  const [showTicketModal, setShowTicketModal] = useState(false);
  const [ticketCategory, setTicketCategory] = useState<TicketCategory>("order_issue");
  const [ticketOrderCode, setTicketOrderCode] = useState("");
  const [ticketSubject, setTicketSubject] = useState("");
  const [ticketDescription, setTicketDescription] = useState("");
  const [ticketPriority, setTicketPriority] = useState<TicketPriority>("normal");
  const [isSubmittingTicket, setIsSubmittingTicket] = useState(false);

  // Search filter
  const [faqSearch, setFaqSearch] = useState("");
  const [expandedFaq, setExpandedFaq] = useState<number | null>(null);

  const loadTickets = async () => {
    setLoadingTickets(true);
    try {
      const data = await fetchPartnerTickets();
      setTickets(data);
    } catch {
      toast.error(t("Failed to fetch support tickets.", "Failed to fetch support tickets."));
    } finally {
      setLoadingTickets(false);
    }
  };

  useEffect(() => {
    loadTickets();
  }, []);

  // Default to first order if available
  useEffect(() => {
    const firstOrder = orders[0];
    if (!selectedOrderCode && firstOrder) {
      setSelectedOrderCode(firstOrder.code);
    }
  }, [orders, selectedOrderCode]);

  const selectedOrder = useMemo(() => {
    return orders.find(
      (o) =>
        o.code?.toLowerCase() === selectedOrderCode.toLowerCase() ||
        o.id?.toLowerCase() === selectedOrderCode.toLowerCase()
    );
  }, [orders, selectedOrderCode]);

  const handleOpenTicketForOrder = (topic?: OrderHelpTopic) => {
    setTicketCategory("order_issue");
    setTicketOrderCode(selectedOrder ? selectedOrder.code : selectedOrderCode);
    if (topic) {
      setTicketSubject(`${t(topic.title, topic.title)} · ${t("Order #", "Order #")}${selectedOrder?.code || selectedOrderCode}`);
      setTicketDescription(`${t("Issue regarding Order #", "Issue regarding Order #")}${selectedOrder?.code || selectedOrderCode}:\n${t(topic.shortDesc, topic.shortDesc)}\n\n${t("Details:", "Details:")}\n`);
      setTicketPriority(topic.defaultPriority);
    } else {
      setTicketSubject(`${t("Order Query", "Order Query")} · ${t("Order #", "Order #")}${selectedOrder?.code || selectedOrderCode}`);
      setTicketDescription("");
      setTicketPriority("normal");
    }
    setShowTicketModal(true);
  };

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ticketSubject.trim() || !ticketDescription.trim()) {
      toast.error(t("Please fill in both the ticket subject and description.", "Please fill in both the ticket subject and description."));
      return;
    }
    setIsSubmittingTicket(true);
    try {
      const categoryLabelMap: Record<TicketCategory, string> = {
        order_issue: t("Order Issue", "Order Issue"),
        payout_finance: t("Payout & Finance", "Payout & Finance"),
        delivery_captain: t("Delivery Fleet", "Delivery Fleet"),
        garment_damage: t("Garment & Quality", "Garment & Quality"),
        store_operations: t("Store Operations", "Store Operations"),
        other: t("General Help", "General Help"),
      };

      const newTicket = await createPartnerTicket({
        category: ticketCategory,
        categoryLabel: categoryLabelMap[ticketCategory],
        ...(ticketOrderCode ? { orderCode: ticketOrderCode } : {}),
        subject: ticketSubject,
        description: ticketDescription,
        priority: ticketPriority,
      });

      setTickets((prev) => [newTicket, ...prev]);
      toast.success(
        t(
          "✓ Support Ticket #{id} created! Our Merchant Ops team will respond shortly.",
          { id: newTicket.id },
          "✓ Support Ticket #{id} created! Our Merchant Ops team will respond shortly."
        )
      );
      setShowTicketModal(false);
      setTicketSubject("");
      setTicketDescription("");
      setTicketOrderCode("");
      setActiveTab("tickets");
    } catch {
      toast.error(t("Failed to create support ticket. Please try again.", "Failed to create support ticket. Please try again."));
    } finally {
      setIsSubmittingTicket(false);
    }
  };

  const translatedFaqs = useMemo(
    () =>
      FAQ_ITEMS.map((item) => ({
        q: t(item.q, item.q),
        a: t(item.a, item.a),
      })),
    [t]
  );

  const filteredFaqs = useMemo(() => {
    if (!faqSearch.trim()) return translatedFaqs;
    const q = faqSearch.toLowerCase();
    return translatedFaqs.filter((item) => item.q.toLowerCase().includes(q) || item.a.toLowerCase().includes(q));
  }, [faqSearch, translatedFaqs]);

  return (
    <PartnerLayout
      activeTab="profile"
      title={t("Help & Support", "Help & Support")}
      subtitle={t("24/7 Partner Desk, Order Issues & Tickets", "24/7 Partner Desk, Order Issues & Tickets")}
    >
      <div className="min-h-full bg-[#F6F7F9] pb-28 text-zinc-950">
        {/* Clean Sticky Unified Header */}
        <header className="sticky top-0 md:top-14 z-30 border-b border-zinc-200/80 bg-white/95 backdrop-blur-md">
          <div className="app-header-safe mx-auto flex max-w-4xl items-center justify-between gap-3 px-4 pb-3 md:px-6 md:pt-3.5">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => navigate({ to: partnerRoutes.profile })}
                aria-label="Back to Profile"
                className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-zinc-200 bg-[#F6F7F9] text-zinc-800 hover:bg-zinc-100 active:scale-95 transition-all cursor-pointer"
              >
                <ArrowLeft className="size-4" />
              </button>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h1 className="truncate text-base font-extrabold tracking-tight text-zinc-950">
                    {t("Help & Support", "Help & Support")}
                  </h1>
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                    <span className="size-1.5 rounded-full bg-emerald-500" />
                    24/7 Live
                  </span>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setTicketCategory("other");
                setTicketOrderCode("");
                setTicketSubject("");
                setTicketDescription("");
                setShowTicketModal(true);
              }}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[#0055FF] hover:bg-[#0044CC] px-3.5 py-2 text-xs font-bold text-white shadow-sm active:scale-95 transition-all cursor-pointer"
            >
              <Plus className="size-3.5" />
              <span>{t("New Ticket", "New Ticket")}</span>
            </button>
          </div>
        </header>

        <div className="mx-auto max-w-4xl space-y-4 px-4 pt-4 md:px-6">
          {/* Contact Strip (Clean Bento Cards) */}
          <div className="grid grid-cols-3 gap-2.5">
            <a
              href="tel:+919258730561"
              className="rounded-[18px] border border-zinc-200/90 bg-white px-3 py-3 text-center transition-all hover:border-[#0055FF]/40 active:scale-[0.98]"
            >
              <span className="mx-auto mb-1.5 flex size-8 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                <PhoneCall className="size-4" />
              </span>
              <p className="text-xs font-extrabold text-zinc-950">{t("Call 24/7", "Call 24/7")}</p>
              <p className="mt-0.5 truncate text-[10.5px] font-semibold text-emerald-700 tabular-nums">
                +91 92587 30561
              </p>
            </a>

            <a
              href="https://wa.me/919258730561?text=Hi%20QuickPress%20Support,%20I%20need%20help%20with%20my%20partner%20store."
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-[18px] border border-zinc-200/90 bg-white px-3 py-3 text-center transition-all hover:border-[#0055FF]/40 active:scale-[0.98]"
            >
              <span className="mx-auto mb-1.5 flex size-8 items-center justify-center rounded-xl bg-[#0055FF]/10 text-[#0055FF]">
                <MessageSquare className="size-4" />
              </span>
              <p className="text-xs font-extrabold text-zinc-950">{t("WhatsApp", "WhatsApp")}</p>
              <p className="mt-0.5 truncate text-[10.5px] font-semibold text-zinc-500">
                {t("Merchant Ops", "Merchant Ops")}
              </p>
            </a>

            <a
              href="mailto:official.quickpress@gmail.com?subject=Partner%20Support%20Request"
              className="rounded-[18px] border border-zinc-200/90 bg-white px-3 py-3 text-center transition-all hover:border-[#0055FF]/40 active:scale-[0.98]"
            >
              <span className="mx-auto mb-1.5 flex size-8 items-center justify-center rounded-xl bg-zinc-100 text-zinc-900">
                <Mail className="size-4" />
              </span>
              <p className="text-xs font-extrabold text-zinc-950">{t("Email Desk", "Email Desk")}</p>
              <p className="mt-0.5 truncate text-[10.5px] font-semibold text-zinc-500">
                official.quickpress
              </p>
            </a>
          </div>

          {/* Segmented Pill Tab Bar */}
          <div className="flex flex-nowrap items-center gap-1 rounded-2xl border border-zinc-200/80 bg-white p-1 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => setActiveTab("order_help")}
              className={`flex-1 shrink-0 whitespace-nowrap flex items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-xs transition-all cursor-pointer ${
                activeTab === "order_help"
                  ? "bg-[#0055FF] text-white font-bold shadow-sm"
                  : "text-zinc-600 font-semibold hover:text-zinc-950"
              }`}
            >
              <Package className="size-3.5 shrink-0" />
              <span>{t("Order Issues", "Order Issues")}</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("general_help")}
              className={`flex-1 shrink-0 whitespace-nowrap flex items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-xs transition-all cursor-pointer ${
                activeTab === "general_help"
                  ? "bg-[#0055FF] text-white font-bold shadow-sm"
                  : "text-zinc-600 font-semibold hover:text-zinc-950"
              }`}
            >
              <Store className="size-3.5 shrink-0" />
              <span>{t("Guides", "Guides")}</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("tickets")}
              className={`flex-1 shrink-0 whitespace-nowrap flex items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-xs transition-all cursor-pointer ${
                activeTab === "tickets"
                  ? "bg-[#0055FF] text-white font-bold shadow-sm"
                  : "text-zinc-600 font-semibold hover:text-zinc-950"
              }`}
            >
              <LifeBuoy className="size-3.5 shrink-0" />
              <span className="tabular-nums">
                {t("Tickets", "Tickets")} ({tickets.length})
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("faqs")}
              className={`flex-1 shrink-0 whitespace-nowrap flex items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-xs transition-all cursor-pointer ${
                activeTab === "faqs"
                  ? "bg-[#0055FF] text-white font-bold shadow-sm"
                  : "text-zinc-600 font-semibold hover:text-zinc-950"
              }`}
            >
              <HelpCircle className="size-3.5 shrink-0" />
              <span>{t("FAQs", "FAQs")}</span>
            </button>
          </div>

          {/* ========================================================================= */}
          {/* TAB 1: ORDER-WISE HELP                                                    */}
          {/* ========================================================================= */}
          {activeTab === "order_help" && (
            <div className="space-y-4">
              {/* Order Selector Sheet */}
              <div className="rounded-[20px] border border-zinc-200/90 bg-white p-4 space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-xs font-extrabold uppercase tracking-wider text-zinc-500">
                    {t("Select Order", "Select Order")}
                  </h2>
                  {selectedOrder && (
                    <Link
                      to={partnerRoutes.orderDetails}
                      params={{ orderId: selectedOrder.id }}
                      className="inline-flex items-center gap-1 text-xs font-bold text-[#0055FF] hover:underline"
                    >
                      <span>{t("Order Details", "Order Details")}</span>
                      <ArrowRight className="size-3.5" />
                    </Link>
                  )}
                </div>

                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
                  {orders.length === 0 ? (
                    <span className="text-xs text-zinc-400">
                      {t("No active orders found", "No active orders found")}
                    </span>
                  ) : (
                    orders.slice(0, 12).map((o) => (
                      <button
                        key={o.id}
                        type="button"
                        onClick={() => setSelectedOrderCode(o.code)}
                        className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-bold border transition-all cursor-pointer tabular-nums ${
                          selectedOrderCode === o.code
                            ? "border-[#0055FF] bg-[#0055FF] text-white shadow-xs"
                            : "border-zinc-200 bg-[#F6F7F9] text-zinc-700 hover:bg-zinc-100"
                        }`}
                      >
                        #{o.code}
                      </button>
                    ))
                  )}
                </div>

                {selectedOrder ? (
                  <div className="rounded-2xl border border-[#dbe4ff] bg-gradient-to-br from-[#f4f7ff] to-white p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#0055FF] text-white">
                        <Package className="size-5" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-extrabold text-zinc-950 tabular-nums">
                            #{selectedOrder.code}
                          </span>
                          <span className="rounded-full bg-white border border-zinc-200 px-2 py-0.5 text-[10px] font-bold text-zinc-700 capitalize">
                            {selectedOrder.stage}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-[11.5px] font-medium text-zinc-600 tabular-nums">
                          {selectedOrder.customerName} · ₹{selectedOrder.amount}
                          {selectedOrder.services?.length ? ` · ${selectedOrder.services.join(", ")}` : ""}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {selectedOrder.customerPhone && (
                        <a
                          href={`tel:${selectedOrder.customerPhone.replace(/\s/g, "")}`}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700 hover:bg-emerald-100"
                        >
                          <PhoneCall className="size-3.5" />
                          <span>{t("Call", "Call")}</span>
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => handleOpenTicketForOrder()}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#0055FF] hover:bg-[#0044CC] px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
                      >
                        <Plus className="size-3.5" />
                        <span>{t("Raise Ticket", "Raise Ticket")}</span>
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>

              {/* Quick Topic List Card (Clean Rows, Zero Description Bloat) */}
              <div>
                <h2 className="px-0.5 pb-2 text-[11px] font-extrabold uppercase tracking-wider text-zinc-500">
                  {t("Quick Issue Pathways", "Quick Issue Pathways")}
                </h2>
                <div className="overflow-hidden rounded-[20px] border border-zinc-200/90 bg-white divide-y divide-zinc-100">
                  {ORDER_HELP_TOPICS.map((topic) => (
                    <button
                      key={topic.id}
                      type="button"
                      onClick={() => handleOpenTicketForOrder(topic)}
                      className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-zinc-50 cursor-pointer"
                    >
                      <span className="truncate text-[13px] font-bold text-zinc-950">
                        {t(topic.title, topic.title)}
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold capitalize ${
                            topic.defaultPriority === "urgent"
                              ? "bg-rose-50 text-rose-700"
                              : topic.defaultPriority === "high"
                                ? "bg-amber-50 text-amber-700"
                                : "bg-zinc-100 text-zinc-600"
                          }`}
                        >
                          {topic.defaultPriority}
                        </span>
                        <ChevronRight className="size-4 text-zinc-400" />
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* 3-Column Escalation Shortcuts */}
              <div className="grid gap-3 sm:grid-cols-3">
                <button
                  type="button"
                  onClick={() => {
                    setTicketCategory("delivery_captain");
                    setTicketOrderCode(selectedOrder?.code || "");
                    setTicketSubject(`${t("Delivery Captain Query", "Delivery Captain Query")}${selectedOrder?.code ? ` · #${selectedOrder.code}` : ""}`);
                    setTicketDescription(t("Captain coordination inquiry:", "Captain coordination inquiry:"));
                    setShowTicketModal(true);
                  }}
                  className="rounded-[18px] border border-zinc-200/90 bg-white p-4 text-left hover:border-[#0055FF]/40 transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between">
                    <span className="flex size-8 items-center justify-center rounded-xl bg-[#0055FF]/10 text-[#0055FF]">
                      <Bike className="size-4" />
                    </span>
                    <ChevronRight className="size-4 text-zinc-400" />
                  </div>
                  <p className="mt-2.5 text-[13px] font-bold text-zinc-950">
                    {t("Captain Dispatch", "Captain Dispatch")}
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setTicketCategory("garment_damage");
                    setTicketOrderCode(selectedOrder?.code || "");
                    setTicketSubject(`${t("Garment Care Query", "Garment Care Query")}${selectedOrder?.code ? ` · #${selectedOrder.code}` : ""}`);
                    setTicketDescription(t("Garment inspection / discrepancy details:", "Garment inspection / discrepancy details:"));
                    setShowTicketModal(true);
                  }}
                  className="rounded-[18px] border border-zinc-200/90 bg-white p-4 text-left hover:border-[#0055FF]/40 transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between">
                    <span className="flex size-8 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                      <Shirt className="size-4" />
                    </span>
                    <ChevronRight className="size-4 text-zinc-400" />
                  </div>
                  <p className="mt-2.5 text-[13px] font-bold text-zinc-950">
                    {t("Garment & Stains", "Garment & Stains")}
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setTicketCategory("payout_finance");
                    setTicketOrderCode(selectedOrder?.code || "");
                    setTicketSubject(`${t("Settlement Query", "Settlement Query")}${selectedOrder?.code ? ` · #${selectedOrder.code}` : ""}`);
                    setTicketDescription(t("Audit net payout breakdown:", "Audit net payout breakdown:"));
                    setShowTicketModal(true);
                  }}
                  className="rounded-[18px] border border-zinc-200/90 bg-white p-4 text-left hover:border-[#0055FF]/40 transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between">
                    <span className="flex size-8 items-center justify-center rounded-xl bg-zinc-100 text-zinc-900">
                      <Wallet className="size-4" />
                    </span>
                    <ChevronRight className="size-4 text-zinc-400" />
                  </div>
                  <p className="mt-2.5 text-[13px] font-bold text-zinc-950">
                    {t("Billing & Payout", "Billing & Payout")}
                  </p>
                </button>
              </div>
            </div>
          )}

          {/* ========================================================================= */}
          {/* TAB 2: STORE & OPERATIONAL GUIDES                                         */}
          {/* ========================================================================= */}
          {activeTab === "general_help" && (
            <div className="grid gap-3.5 md:grid-cols-2">
              <div className="rounded-[20px] border border-zinc-200/90 bg-white p-4 space-y-3">
                <div className="flex items-center gap-2.5">
                  <span className="flex size-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                    <Wallet className="size-4.5" />
                  </span>
                  <h3 className="text-[13px] font-extrabold text-zinc-950">
                    {t("Payouts, Bank & GST", "Payouts, Bank & GST")}
                  </h3>
                </div>
                <div className="space-y-2 text-xs text-zinc-600">
                  <div className="rounded-xl bg-[#F6F7F9] p-3">
                    <p className="font-bold text-zinc-950">{t("7-Day Weekly Cycles", "7-Day Weekly Cycles")}</p>
                    <p className="mt-0.5">{t("Delivered orders settle weekly to your verified bank via IMPS/NEFT.", "Delivered orders settle weekly to your verified bank via IMPS/NEFT.")}</p>
                  </div>
                  <div className="rounded-xl bg-[#F6F7F9] p-3">
                    <p className="font-bold text-zinc-950">{t("PDF & Excel Audit Statements", "PDF & Excel Audit Statements")}</p>
                    <p className="mt-0.5">{t("Download double-entry settlement statements & monthly GST invoices from Earnings.", "Download double-entry settlement statements & monthly GST invoices from Earnings.")}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setTicketCategory("payout_finance");
                    setTicketSubject(t("Payout Settlement Query", "Payout Settlement Query"));
                    setTicketDescription(t("Please assist with my store payout / bank settlement query:", "Please assist with my store payout / bank settlement query:"));
                    setShowTicketModal(true);
                  }}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0055FF]/10 hover:bg-[#0055FF]/15 py-2.5 text-xs font-bold text-[#0055FF] cursor-pointer"
                >
                  <span>{t("Raise Payout Query", "Raise Payout Query")}</span>
                  <ArrowRight className="size-3.5" />
                </button>
              </div>

              <div className="rounded-[20px] border border-zinc-200/90 bg-white p-4 space-y-3">
                <div className="flex items-center gap-2.5">
                  <span className="flex size-9 items-center justify-center rounded-xl bg-[#0055FF]/10 text-[#0055FF]">
                    <Bike className="size-4.5" />
                  </span>
                  <h3 className="text-[13px] font-extrabold text-zinc-950">
                    {t("Delivery Fleet & OTP", "Delivery Fleet & OTP")}
                  </h3>
                </div>
                <div className="space-y-2 text-xs text-zinc-600">
                  <div className="rounded-xl bg-[#F6F7F9] p-3">
                    <p className="font-bold text-zinc-950">{t("4-Digit Dispatch OTP", "4-Digit Dispatch OTP")}</p>
                    <p className="mt-0.5">{t("Always verify the captain's 4-digit code before handing over packed garments.", "Always verify the captain's 4-digit code before handing over packed garments.")}</p>
                  </div>
                  <div className="rounded-xl bg-[#F6F7F9] p-3">
                    <p className="font-bold text-zinc-950">{t("Continuous Captain Delivery SOP", "Continuous Captain Delivery SOP")}</p>
                    <p className="mt-0.5">{t("Same Captain returns for doorstep delivery once ready; standby captains auto-assign on Captain opt-out.", "Same Captain returns for doorstep delivery once ready; standby captains auto-assign on Captain opt-out.")}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setTicketCategory("delivery_captain");
                    setTicketSubject(t("Fleet Dispatch Assistance", "Fleet Dispatch Assistance"));
                    setTicketDescription(t("Please assist with delivery captain dispatch / logistics query:", "Please assist with delivery captain dispatch / logistics query:"));
                    setShowTicketModal(true);
                  }}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0055FF]/10 hover:bg-[#0055FF]/15 py-2.5 text-xs font-bold text-[#0055FF] cursor-pointer"
                >
                  <span>{t("Contact Logistics", "Contact Logistics")}</span>
                  <ArrowRight className="size-3.5" />
                </button>
              </div>

              <div className="rounded-[20px] border border-zinc-200/90 bg-white p-4 space-y-3">
                <div className="flex items-center gap-2.5">
                  <span className="flex size-9 items-center justify-center rounded-xl bg-zinc-100 text-zinc-900">
                    <Shirt className="size-4.5" />
                  </span>
                  <h3 className="text-[13px] font-extrabold text-zinc-950">
                    {t("Garment Care & Supplies", "Garment Care & Supplies")}
                  </h3>
                </div>
                <div className="space-y-2 text-xs text-zinc-600">
                  <div className="rounded-xl bg-[#F6F7F9] p-3">
                    <p className="font-bold text-zinc-950">{t("Quality Standards", "Quality Standards")}</p>
                    <p className="mt-0.5">{t("Formal shirts require crisp collar steam pressing; silks wrapped in tissue.", "Formal shirts require crisp collar steam pressing; silks wrapped in tissue.")}</p>
                  </div>
                  <div className="rounded-xl bg-[#F6F7F9] p-3">
                    <p className="font-bold text-zinc-950">{t("Official Packaging Bags", "Official Packaging Bags")}</p>
                    <p className="mt-0.5">{t("Order subsidized QuickPress laundry bags and garment tags in bundles of 250.", "Order subsidized QuickPress laundry bags and garment tags in bundles of 250.")}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setTicketCategory("garment_damage");
                    setTicketSubject(t("Packaging Supplies Request", "Packaging Supplies Request"));
                    setTicketDescription(t("Request for packaging materials or quality assistance:", "Request for packaging materials or quality assistance:"));
                    setShowTicketModal(true);
                  }}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0055FF]/10 hover:bg-[#0055FF]/15 py-2.5 text-xs font-bold text-[#0055FF] cursor-pointer"
                >
                  <span>{t("Request Supplies", "Request Supplies")}</span>
                  <ArrowRight className="size-3.5" />
                </button>
              </div>

              <div className="rounded-[20px] border border-zinc-200/90 bg-white p-4 space-y-3">
                <div className="flex items-center gap-2.5">
                  <span className="flex size-9 items-center justify-center rounded-xl bg-zinc-100 text-zinc-900">
                    <Store className="size-4.5" />
                  </span>
                  <h3 className="text-[13px] font-extrabold text-zinc-950">
                    {t("Store Operations & Holidays", "Store Operations & Holidays")}
                  </h3>
                </div>
                <div className="space-y-2 text-xs text-zinc-600">
                  <div className="rounded-xl bg-[#F6F7F9] p-3">
                    <p className="font-bold text-zinc-950">{t("Peak Rush Buffer", "Peak Rush Buffer")}</p>
                    <p className="mt-0.5">{t("Toggle store offline or enable +30m rush buffer during peak laundry loads.", "Toggle store offline or enable +30m rush buffer during peak laundry loads.")}</p>
                  </div>
                  <div className="rounded-xl bg-[#F6F7F9] p-3">
                    <p className="font-bold text-zinc-950">{t("Timings & Weekly Off", "Timings & Weekly Off")}</p>
                    <p className="mt-0.5">{t("Manage pickup hours, slot capacity and weekly holidays from Profile or Shop.", "Manage pickup hours, slot capacity and weekly holidays from Profile or Shop.")}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => navigate({ to: partnerRoutes.profile })}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0055FF]/10 hover:bg-[#0055FF]/15 py-2.5 text-xs font-bold text-[#0055FF] cursor-pointer"
                >
                  <span>{t("Open Store Profile", "Open Store Profile")}</span>
                  <ArrowRight className="size-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* ========================================================================= */}
          {/* TAB 3: SUPPORT TICKETS LIST                                               */}
          {/* ========================================================================= */}
          {activeTab === "tickets" && (
            <div className="space-y-3.5">
              <div className="flex items-center justify-between px-0.5">
                <h2 className="text-[11px] font-extrabold uppercase tracking-wider text-zinc-500">
                  {t("Support Tickets", "Support Tickets")} ({tickets.length})
                </h2>

                <button
                  type="button"
                  onClick={loadTickets}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-xs font-bold text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                >
                  <RefreshCw className={`size-3.5 ${loadingTickets ? "animate-spin text-[#0055FF]" : ""}`} />
                  <span>{t("Refresh", "Refresh")}</span>
                </button>
              </div>

              {tickets.length === 0 ? (
                <div className="rounded-[20px] border border-zinc-200/90 bg-white p-10 text-center space-y-2">
                  <LifeBuoy className="size-9 text-zinc-300 mx-auto" />
                  <h3 className="text-sm font-extrabold text-zinc-950">{t("No support tickets", "No support tickets")}</h3>
                  <p className="text-xs text-zinc-500">
                    {t("All store operations are running smoothly.", "All store operations are running smoothly.")}
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {tickets.map((ticket) => (
                    <div
                      key={ticket.id}
                      className="rounded-[20px] border border-zinc-200/90 bg-white p-4 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono text-xs font-extrabold text-[#0055FF] bg-[#0055FF]/10 px-2 py-0.5 rounded-lg tabular-nums">
                              #{ticket.id}
                            </span>
                            <span
                              className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-bold border ${
                                ticket.status === "resolved"
                                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                  : ticket.status === "in_review"
                                    ? "bg-blue-50 text-[#0055FF] border-blue-200"
                                    : "bg-amber-50 text-amber-800 border-amber-200"
                              }`}
                            >
                              {ticket.status === "resolved"
                                ? t("Resolved", "Resolved")
                                : ticket.status === "in_review"
                                  ? t("In Review", "In Review")
                                  : t("Open", "Open")}
                            </span>
                            {ticket.orderCode && (
                              <span className="rounded-md bg-[#F6F7F9] px-2 py-0.5 text-[10.5px] font-bold text-zinc-700 tabular-nums">
                                #{ticket.orderCode}
                              </span>
                            )}
                          </div>
                          <h4 className="mt-2 text-[13px] font-extrabold text-zinc-950">{ticket.subject}</h4>
                          <p className="mt-1 text-xs text-zinc-600 leading-relaxed whitespace-pre-line">
                            {ticket.description}
                          </p>
                        </div>

                        <span className="text-[11px] font-medium text-zinc-400 shrink-0 tabular-nums">
                          {formatLocaleDate(ticket.createdAt, {
                            day: "numeric",
                            month: "short",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                      </div>

                      {ticket.supportReply && (
                        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-xs">
                          <div className="flex items-center gap-1.5 font-bold text-emerald-900">
                            <ShieldCheck className="size-3.5 text-emerald-600" />
                            <span>{t("Merchant Ops Reply", "Merchant Ops Reply")}</span>
                          </div>
                          <p className="mt-1 text-emerald-900 leading-relaxed">{ticket.supportReply}</p>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ========================================================================= */}
          {/* TAB 4: MERCHANT FAQS ACCORDION                                            */}
          {/* ========================================================================= */}
          {activeTab === "faqs" && (
            <div className="rounded-[20px] border border-zinc-200/90 bg-white p-4 space-y-3.5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-zinc-100">
                <h2 className="text-xs font-extrabold uppercase tracking-wider text-zinc-500">
                  {t("Partner FAQs", "Partner FAQs")}
                </h2>
                <div className="w-full sm:w-64">
                  <input
                    type="text"
                    placeholder={t("Search FAQs...", "Search FAQs...")}
                    value={faqSearch}
                    onChange={(e) => setFaqSearch(e.target.value)}
                    className="w-full rounded-xl border border-zinc-200 bg-[#F6F7F9] px-3 py-2 text-xs font-medium text-zinc-950 placeholder:text-zinc-400 focus:border-[#0055FF] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              <div className="divide-y divide-zinc-100">
                {filteredFaqs.map((faq, idx) => {
                  const isOpen = expandedFaq === idx;
                  return (
                    <div key={idx} className="py-3 first:pt-0 last:pb-0">
                      <button
                        type="button"
                        onClick={() => setExpandedFaq(isOpen ? null : idx)}
                        className="w-full flex items-center justify-between text-left text-[13px] font-bold text-zinc-950 hover:text-[#0055FF] cursor-pointer"
                      >
                        <span className="pr-4">{faq.q}</span>
                        <ChevronDown
                          className={`size-4 shrink-0 text-zinc-400 transition-transform ${isOpen ? "rotate-180 text-[#0055FF]" : ""}`}
                        />
                      </button>
                      {isOpen && (
                        <p className="mt-2.5 text-xs text-zinc-600 leading-relaxed bg-[#F6F7F9] p-3 rounded-xl">
                          {faq.a}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Raise Support Ticket Modal */}
        {showTicketModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/60 p-4 backdrop-blur-xs">
            <div className="w-full max-w-lg rounded-[26px] border border-zinc-200/90 bg-white p-5 sm:p-6 shadow-2xl space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-zinc-100">
                <div className="flex items-center gap-2.5">
                  <span className="flex size-8 items-center justify-center rounded-xl bg-[#0055FF]/10 text-[#0055FF]">
                    <LifeBuoy className="size-4.5" />
                  </span>
                  <h3 className="text-sm font-extrabold text-zinc-950">
                    {t("Raise Support Ticket", "Raise Support Ticket")}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowTicketModal(false)}
                  className="flex size-8 items-center justify-center rounded-full bg-[#F6F7F9] text-zinc-500 hover:text-zinc-950 cursor-pointer"
                >
                  <X className="size-4" />
                </button>
              </div>

              <form onSubmit={handleCreateTicket} className="space-y-3.5 text-xs">
                <div>
                  <label className="block font-bold text-zinc-600 mb-1">{t("Issue Category", "Issue Category")}</label>
                  <select
                    value={ticketCategory}
                    onChange={(e) => setTicketCategory(e.target.value as TicketCategory)}
                    className="w-full rounded-xl border border-zinc-200 bg-[#F6F7F9] px-3 py-2 text-xs font-semibold text-zinc-950 focus:bg-white focus:border-[#0055FF] focus:outline-none"
                  >
                    <option value="order_issue">{t("Active Order Issue", "Active Order Issue")}</option>
                    <option value="payout_finance">{t("Bank Payout & Settlement", "Bank Payout & Settlement")}</option>
                    <option value="delivery_captain">{t("Delivery Captain / Logistics", "Delivery Captain / Logistics")}</option>
                    <option value="garment_damage">{t("Garment Care, Stains & Damage", "Garment Care, Stains & Damage")}</option>
                    <option value="store_operations">{t("Store Operations & Packaging", "Store Operations & Packaging")}</option>
                    <option value="other">{t("General Merchant Support", "General Merchant Support")}</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-zinc-600 mb-1">
                    {t("Related Order Code", "Related Order Code")} <span className="font-normal text-zinc-400">({t("Optional", "Optional")})</span>
                  </label>
                  <input
                    type="text"
                    placeholder={t("e.g. QP-4040", "e.g. QP-4040")}
                    value={ticketOrderCode}
                    onChange={(e) => setTicketOrderCode(e.target.value)}
                    className="w-full rounded-xl border border-zinc-200 bg-[#F6F7F9] px-3 py-2 text-xs font-semibold text-zinc-950 focus:bg-white focus:border-[#0055FF] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block font-bold text-zinc-600 mb-1">{t("Subject", "Subject")}</label>
                  <input
                    type="text"
                    required
                    placeholder={t("Brief summary of the issue...", "Brief summary of the issue...")}
                    value={ticketSubject}
                    onChange={(e) => setTicketSubject(e.target.value)}
                    className="w-full rounded-xl border border-zinc-200 bg-[#F6F7F9] px-3 py-2 text-xs font-semibold text-zinc-950 focus:bg-white focus:border-[#0055FF] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block font-bold text-zinc-600 mb-1">{t("Details", "Details")}</label>
                  <textarea
                    rows={4}
                    required
                    placeholder={t("Describe what happened and what action is required...", "Describe what happened and what action is required...")}
                    value={ticketDescription}
                    onChange={(e) => setTicketDescription(e.target.value)}
                    className="w-full rounded-xl border border-zinc-200 bg-[#F6F7F9] p-3 text-xs text-zinc-950 focus:bg-white focus:border-[#0055FF] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block font-bold text-zinc-600 mb-1.5">{t("Urgency", "Urgency")}</label>
                  <div className="flex items-center gap-2">
                    {(["normal", "high", "urgent"] as TicketPriority[]).map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => setTicketPriority(p)}
                        className={`rounded-full px-3.5 py-1.5 text-xs font-bold capitalize border cursor-pointer transition-colors ${
                          ticketPriority === p
                            ? "border-[#0055FF] bg-[#0055FF] text-white"
                            : "border-zinc-200 bg-[#F6F7F9] text-zinc-700 hover:bg-zinc-100"
                        }`}
                      >
                        {t(p, p)}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="pt-2 flex items-center justify-end gap-2 border-t border-zinc-100">
                  <button
                    type="button"
                    onClick={() => setShowTicketModal(false)}
                    className="rounded-xl border border-zinc-200 bg-white px-4 py-2 text-xs font-bold text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                  >
                    {t("Cancel", "Cancel")}
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmittingTicket}
                    className="inline-flex items-center gap-2 rounded-xl bg-[#0055FF] hover:bg-[#0044CC] px-5 py-2 text-xs font-bold text-white disabled:bg-zinc-300 active:scale-95 transition-all cursor-pointer"
                  >
                    {isSubmittingTicket ? (
                      <span className="size-3.5 animate-spin rounded-full border-2 border-white border-t-transparent" />
                    ) : (
                      <Send className="size-3.5" />
                    )}
                    <span>{t("Submit Ticket", "Submit Ticket")}</span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </PartnerLayout>
  );
}

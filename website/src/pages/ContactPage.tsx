import React, { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Phone,
  Mail,
  MessageCircle,
  Clock,
  MapPin,
  ShieldCheck,
  Store,
  Building2,
  Check,
  ChevronDown,
  ArrowRight,
  ArrowLeft,
  Copy,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";
import { PageType, ModalType } from "@/types";
import { apiUrl } from "@/utils/api";
import { trackEvent } from "@/utils/analytics";

interface DepartmentChannel {
  id: string;
  label: string;
  title: string;
  desc: string;
  email: string;
  sla: string;
  icon: typeof Phone;
  actionType: "call" | "navigate_b2b" | "modal_partner";
}

const DEPARTMENT_CHANNELS: DepartmentChannel[] = [
  {
    id: "customer",
    label: "Orders & Support",
    title: "Customer Support Desk",
    desc: "Active pickups, OTP handover queries, fabric care notes, and invoice or refund assistance.",
    email: "official.quickpress@gmail.com",
    sla: "10–20 min reply",
    icon: Phone,
    actionType: "call",
  },
  {
    id: "partner",
    label: "Shop Onboarding",
    title: "Laundromat Partners",
    desc: "Connect your local laundry or dry-clean shop to digital orders, OTP tagging, and scheduled payouts.",
    email: "partner@withquickpress.com",
    sla: "24h onboarding",
    icon: Store,
    actionType: "modal_partner",
  },
  {
    id: "b2b",
    label: "Enterprise Billing",
    title: "B2B & Institutional Care",
    desc: "Scheduled linen and uniform care for hostels, clinics, hotels, and teams with monthly GST invoices.",
    email: "b2b@withquickpress.com",
    sla: "Dedicated coordinator",
    icon: Building2,
    actionType: "navigate_b2b",
  },
];

const INQUIRY_PURPOSES = [
  { id: "customer", label: "Customer Care" },
  { id: "partner", label: "Partner Store" },
  { id: "b2b", label: "B2B Bulk Care" },
  { id: "consultation", label: "Callback" },
  { id: "feedback", label: "Grievance" },
];

const FAQS = [
  {
    q: "How fast does a QuickPress Captain reach for doorstep pickup?",
    a: "In active service zones like Kasganj and nearby areas, express pickups dispatch within ~15 minutes of confirmation, with scheduled pickup slots also available for later in the day.",
  },
  {
    q: "How do I share special instructions for delicate garments?",
    a: "Mention fabric or stain notes while booking or share your Order ID in the support form here. Partner hubs check garment tags before washing or steam ironing and keep each customer order tagged in separate bags.",
  },
  {
    q: "How can a local laundry or dry-clean shop join QuickPress?",
    a: "Click Apply as Partner on this page or open the Partner portal. Our ops team verifies your shop details, KYC/PAN information, and service catalog within 24–48 hours.",
  },
  {
    q: "How are customer privacy and garment handovers protected?",
    a: "Doorstep pickup and final delivery both use OTP verification, and each bag stays tagged per order ID so items are never mixed between households.",
  },
  {
    q: "How do I raise a grievance or report a missing/damaged item?",
    a: "Select Grievance in the form, enter your Order ID and details, or email official.quickpress@gmail.com directly. Claims are reviewed and resolved within 48 business hours.",
  },
];

export function ContactPage({
  onNavigate,
  onOpenModal,
}: {
  onNavigate: (page: PageType) => void;
  onOpenModal: (type: ModalType) => void;
}) {
  const [inquiryType, setInquiryType] = useState<string>("customer");
  const [city, setCity] = useState<string>("Kasganj");
  const [fullName, setFullName] = useState<string>("");
  const [phone, setPhone] = useState<string>("");
  const [email, setEmail] = useState<string>("");
  const [orderId, setOrderId] = useState<string>("");
  const [message, setMessage] = useState<string>("");
  const [isConsultation, setIsConsultation] = useState<boolean>(false);
  const [formError, setFormError] = useState<string>("");
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [submittedTicket, setSubmittedTicket] = useState<string | null>(null);
  const [copiedTicket, setCopiedTicket] = useState<boolean>(false);
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);
  const [supportChannels, setSupportChannels] = useState<{
    dialUri: string;
    whatsappBaseUri: string;
  } | null>(null);
  const [isDialing, setIsDialing] = useState<boolean>(false);

  // Pre-load dial & WhatsApp URIs from backend so phone numbers stay server-side
  useEffect(() => {
    let active = true;
    fetch(apiUrl("/api/public/support-contact"))
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data?.dialUri) {
          setSupportChannels({
            dialUri: data.dialUri,
            whatsappBaseUri: data.whatsappBaseUri || "",
          });
        }
      })
      .catch(() => {
        // Fallback uses backend redirect endpoint on button click
      });
    return () => {
      active = false;
    };
  }, []);

  const handleDialSupport = async () => {
    if (supportChannels?.dialUri) {
      window.location.href = supportChannels.dialUri;
      return;
    }
    setIsDialing(true);
    try {
      const res = await fetch(apiUrl("/api/public/support-contact"));
      if (res.ok) {
        const data = await res.json();
        if (data?.dialUri) {
          setSupportChannels({
            dialUri: data.dialUri,
            whatsappBaseUri: data.whatsappBaseUri || "",
          });
          window.location.href = data.dialUri;
          return;
        }
      }
    } catch {
      // Fallback to direct backend 302 redirect
    } finally {
      setIsDialing(false);
    }
    window.location.href = apiUrl("/api/public/support-contact/dial?channel=call");
  };

  const handleOpenWhatsApp = async (prefillText: string) => {
    const encoded = encodeURIComponent(prefillText);
    if (supportChannels?.whatsappBaseUri) {
      window.open(`${supportChannels.whatsappBaseUri}?text=${encoded}`, "_blank", "noopener,noreferrer");
      return;
    }
    try {
      const res = await fetch(apiUrl("/api/public/support-contact"));
      if (res.ok) {
        const data = await res.json();
        if (data?.whatsappBaseUri) {
          setSupportChannels({
            dialUri: data.dialUri || "",
            whatsappBaseUri: data.whatsappBaseUri,
          });
          window.open(`${data.whatsappBaseUri}?text=${encoded}`, "_blank", "noopener,noreferrer");
          return;
        }
      }
    } catch {
      // Fallback to backend 302 redirect
    }
    window.open(
      apiUrl(`/api/public/support-contact/dial?channel=whatsapp&text=${encoded}`),
      "_blank",
      "noopener,noreferrer"
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");

    const trimmedName = fullName.trim();
    const cleanedPhone = phone.replace(/\D/g, "");
    const trimmedMessage = message.trim();

    if (!trimmedName || cleanedPhone.length < 10 || !trimmedMessage) {
      setFormError("Please enter your full name, a valid 10-digit phone number, and your message.");
      return;
    }

    setIsSubmitting(true);
    const consultationFlag = isConsultation || inquiryType === "consultation";
    const prefix = consultationFlag ? "QP-CALL" : "QP-INQ";
    let generatedTicket = `${prefix}-${Math.floor(100000 + Math.random() * 900000)}`;

    const payload = {
      fullName: trimmedName,
      phone: cleanedPhone,
      email: email.trim(),
      inquiryType,
      city,
      orderId: orderId.trim(),
      message: trimmedMessage,
      isConsultation: consultationFlag,
      status: "new",
      createdAt: new Date().toISOString(),
    };

    try {
      const res = await fetch(apiUrl("/api/public/contact-inquiries"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        const data = await res.json();
        generatedTicket = data.inquiryId || generatedTicket;
      }
    } catch {
      // Fallback to local inquiry cache when offline or API unreachable
    } finally {
      try {
        const cached = JSON.parse(localStorage.getItem("qp_submitted_contact_inquiries") || "[]");
        cached.unshift({ ...payload, id: generatedTicket, _id: generatedTicket });
        localStorage.setItem("qp_submitted_contact_inquiries", JSON.stringify(cached.slice(0, 50)));
      } catch {
        /* ignore storage failure */
      }

      setSubmittedTicket(generatedTicket);
      trackEvent("generate_lead", {
        lead_type: "contact_page",
        inquiry_type: payload.inquiryType || "general",
      });
      setIsSubmitting(false);
    }
  };

  const handleCopyTicket = () => {
    if (!submittedTicket) return;
    navigator.clipboard?.writeText(submittedTicket).then(() => {
      setCopiedTicket(true);
      setTimeout(() => setCopiedTicket(false), 2000);
    }).catch(() => {});
  };

  const handleResetForm = () => {
    setSubmittedTicket(null);
    setFormError("");
    setFullName("");
    setPhone("");
    setEmail("");
    setOrderId("");
    setMessage("");
    setIsConsultation(false);
  };

  return (
    <div className="pt-8 sm:pt-12 pb-20 bg-white text-[#0C0C0C] font-sans overflow-hidden">
      {/* Subtle inline back navigation since top page header is removed */}
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pb-4 flex items-center justify-between">
        <button
          type="button"
          onClick={() => onNavigate("home")}
          className="inline-flex items-center gap-2 text-xs font-semibold text-[#4B5563] hover:text-[#05AC5F] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to QuickPress</span>
        </button>
        <span className="text-[11px] font-semibold text-[#666666]">
          QuickPress Support
        </span>
      </div>

      {/* ─── 1. Editorial Header & Direct Reach Strip ────────────────────────── */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-4 pb-12">
        <div className="max-w-3xl space-y-4">
          <span className="text-xs font-bold tracking-[0.2em] uppercase text-[#048A4C] block">
            SUPPORT &amp; PARTNERSHIPS
          </span>
          <motion.h1
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
            className="text-4xl sm:text-6xl font-bold tracking-[-0.04em] leading-[1.06] text-[#0C0C0C]"
          >
            Direct support for{" "}
            <span className="text-[#05AC5F]">orders, shops &amp; teams.</span>
          </motion.h1>
          <p className="text-base sm:text-lg text-[#4B5563] leading-relaxed">
            Reach our operations desk for active pickup help, local laundromat onboarding, B2B billing, or official grievance resolution.
          </p>
        </div>

        {/* 4 Clean Quick-Contact Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 pt-8">
          <button
            type="button"
            onClick={handleDialSupport}
            disabled={isDialing}
            className="rounded-2xl bg-[#F9FAFC] hover:bg-white border border-[#DDE5ED] hover:border-[#05AC5F] p-4 flex items-center gap-3.5 transition-colors cursor-pointer text-left"
          >
            <div className="w-10 h-10 rounded-xl bg-[#E8F5EE] text-[#048A4C] flex items-center justify-center shrink-0">
              <Phone className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-[#666666]">Support Helpline</div>
              <div className="text-sm font-bold text-[#0C0C0C] truncate">
                {isDialing ? "Connecting..." : "Tap to Call Helpline"}
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() =>
              handleOpenWhatsApp("Hi QuickPress Support, I need help with my order.")
            }
            className="rounded-2xl bg-[#F9FAFC] hover:bg-white border border-[#DDE5ED] hover:border-[#05AC5F] p-4 flex items-center gap-3.5 transition-colors cursor-pointer text-left"
          >
            <div className="w-10 h-10 rounded-xl bg-[#E8F5EE] text-[#048A4C] flex items-center justify-center shrink-0">
              <MessageCircle className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-[#666666]">WhatsApp Desk</div>
              <div className="text-sm font-bold text-[#0C0C0C] truncate">Chat with Ops</div>
            </div>
          </button>

          <a
            href="mailto:official.quickpress@gmail.com"
            className="rounded-2xl bg-[#F9FAFC] hover:bg-white border border-[#DDE5ED] hover:border-[#05AC5F] p-4 flex items-center gap-3.5 transition-colors cursor-pointer"
          >
            <div className="w-10 h-10 rounded-xl bg-[#E8F5EE] text-[#048A4C] flex items-center justify-center shrink-0">
              <Mail className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-[#666666]">Email &amp; Grievance</div>
              <div className="text-sm font-bold text-[#0C0C0C] truncate">official.quickpress@gmail.com</div>
            </div>
          </a>

          <div className="rounded-2xl bg-[#F9FAFC] border border-[#DDE5ED] p-4 flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-white border border-[#DDE5ED] text-[#048A4C] flex items-center justify-center shrink-0">
              <Clock className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-[#666666]">Service Hours</div>
              <div className="text-sm font-bold text-[#0C0C0C] truncate">7:00 AM – 10:00 PM IST</div>
            </div>
          </div>
        </div>
      </section>

      {/* ─── 2. Department Cards (Clean 3-Column Strip) ──────────────────────── */}
      <section className="py-12 bg-[#F9FAFC] border-y border-[#DDE5ED]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {DEPARTMENT_CHANNELS.map((ch) => {
              const Icon = ch.icon;
              return (
                <div
                  key={ch.id}
                  className="rounded-3xl bg-white border border-[#DDE5ED] hover:border-[#05AC5F] p-6 sm:p-7 flex flex-col justify-between transition-colors text-left space-y-5"
                >
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <div className="w-11 h-11 rounded-2xl bg-[#F4FBF7] border border-[#CDE7D8] text-[#048A4C] flex items-center justify-center">
                        <Icon className="w-5 h-5" />
                      </div>
                      <span className="text-[11px] font-bold text-[#048A4C] bg-[#E8F5EE] px-2.5 py-1 rounded-full">
                        {ch.sla}
                      </span>
                    </div>

                    <div>
                      <span className="text-[11px] font-bold uppercase tracking-wider text-[#666666] block mb-1">
                        {ch.label}
                      </span>
                      <h2 className="font-accent text-xl font-bold text-[#0C0C0C]">{ch.title}</h2>
                    </div>

                    <p className="text-sm text-[#4B5563] leading-relaxed">{ch.desc}</p>
                  </div>

                  <div className="pt-4 border-t border-[#F4F7F9] space-y-3">
                    <div className="text-xs text-[#666666] flex items-center justify-between gap-2">
                      <span>Email</span>
                      <a
                        href={`mailto:${ch.email}`}
                        className="font-semibold text-[#0C0C0C] hover:text-[#048A4C] truncate"
                      >
                        {ch.email}
                      </a>
                    </div>

                    {ch.actionType === "call" && (
                      <button
                        type="button"
                        onClick={handleDialSupport}
                        disabled={isDialing}
                        className="w-full py-3 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] text-white font-bold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
                      >
                        <Phone className="w-3.5 h-3.5" />
                        <span>{isDialing ? "Dialing..." : "Call Support Desk"}</span>
                      </button>
                    )}

                    {ch.actionType === "modal_partner" && (
                      <button
                        type="button"
                        onClick={() => onOpenModal("partner")}
                        className="w-full py-3 rounded-xl bg-[#0C0C0C] hover:bg-[#1F2937] text-white font-bold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
                      >
                        <span>Apply as Partner Shop</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    )}

                    {ch.actionType === "navigate_b2b" && (
                      <button
                        type="button"
                        onClick={() => onNavigate("b2b-partner")}
                        className="w-full py-3 rounded-xl bg-white border border-[#DDE5ED] hover:border-[#05AC5F] text-[#0C0C0C] hover:text-[#048A4C] font-bold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
                      >
                        <span>Explore B2B Care</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* ─── 3. Priority Support Ticket Form + Registered Office Directory ───── */}
      <section id="inquiry-form-section" className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left: Form */}
          <div className="lg:col-span-7 rounded-3xl bg-white border border-[#DDE5ED] p-6 sm:p-9 shadow-xs space-y-6 text-left">
            <div>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-[-0.03em] text-[#0C0C0C]">
                Send an inquiry or order query
              </h2>
              <p className="text-sm text-[#4B5563] mt-1">
                Typical response time is 10–20 minutes during service hours (7:00 AM – 10:00 PM IST).
              </p>
            </div>

            {submittedTicket ? (
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className="rounded-2xl bg-[#F4FBF7] border border-[#BDE2CE] p-6 sm:p-8 text-center space-y-5"
              >
                <div className="w-12 h-12 rounded-2xl bg-[#05AC5F] text-white flex items-center justify-center mx-auto">
                  <Check className="w-6 h-6" />
                </div>

                <div className="space-y-1.5">
                  <h3 className="text-xl font-bold text-[#0C0C0C]">Inquiry received</h3>
                  <p className="text-sm text-[#333333] max-w-md mx-auto">
                    Thank you, <strong>{fullName}</strong>. Our operations team has logged your request and will contact <strong>+91 {phone}</strong> shortly.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleCopyTicket}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white border border-[#DDE5ED] hover:border-[#05AC5F] text-sm font-bold text-[#0C0C0C] cursor-pointer transition-colors"
                >
                  <span>Ticket: {submittedTicket}</span>
                  {copiedTicket ? (
                    <CheckCircle2 className="w-4 h-4 text-[#05AC5F]" />
                  ) : (
                    <Copy className="w-4 h-4 text-[#666666]" />
                  )}
                </button>

                <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      handleOpenWhatsApp(
                        `Hi QuickPress, I submitted ticket ${submittedTicket} (${inquiryType}). Name: ${fullName}`
                      )
                    }
                    className="px-5 py-3 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] text-white font-bold text-xs inline-flex items-center gap-2 transition-colors cursor-pointer"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>Follow Up on WhatsApp</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleResetForm}
                    className="px-5 py-3 rounded-xl bg-white border border-[#DDE5ED] hover:border-[#05AC5F] text-[#0C0C0C] font-bold text-xs transition-colors cursor-pointer"
                  >
                    Submit Another Inquiry
                  </button>
                </div>
              </motion.div>
            ) : (
              <form onSubmit={handleSubmit} noValidate className="space-y-5">
                {formError && (
                  <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-xs font-semibold text-rose-700 flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{formError}</span>
                  </div>
                )}

                <div>
                  <label className="text-xs font-bold text-[#333333] block mb-2">
                    Inquiry Purpose
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {INQUIRY_PURPOSES.map((item) => {
                      const active = inquiryType === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            setInquiryType(item.id);
                            if (item.id === "consultation") setIsConsultation(true);
                          }}
                          className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                            active
                              ? "bg-[#05AC5F] text-white border-[#05AC5F]"
                              : "bg-[#F9FAFC] text-[#333333] border-[#DDE5ED] hover:border-[#05AC5F]"
                          }`}
                        >
                          {item.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="contact-full-name" className="text-xs font-bold text-[#333333] block mb-1.5">
                      Full Name *
                    </label>
                    <input
                      id="contact-full-name"
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="e.g. Rahul Sharma"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C] bg-white transition-colors"
                    />
                  </div>

                  <div>
                    <label htmlFor="contact-phone" className="text-xs font-bold text-[#333333] block mb-1.5">
                      Phone Number *
                    </label>
                    <div className="flex">
                      <span className="inline-flex items-center px-3 rounded-l-xl border border-r-0 border-[#DDE5ED] bg-[#F9FAFC] text-[#333333] text-xs font-bold">
                        +91
                      </span>
                      <input
                        id="contact-phone"
                        type="tel"
                        required
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="98765 43210"
                        className="w-full px-3.5 py-2.5 rounded-r-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C] bg-white transition-colors"
                      />
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="contact-email" className="text-xs font-bold text-[#333333] block mb-1.5">
                      Email Address (Optional)
                    </label>
                    <input
                      id="contact-email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@example.com"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C] bg-white transition-colors"
                    />
                  </div>

                  <div>
                    <label htmlFor="contact-city" className="text-xs font-bold text-[#333333] block mb-1.5">
                      City / Service Zone
                    </label>
                    <select
                      id="contact-city"
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C] bg-white transition-colors"
                    >
                      <option value="Kasganj">Kasganj (Active Operations Hub)</option>
                      <option value="Western UP">Western UP (Aligarh / Agra / Mathura)</option>
                      <option value="Delhi NCR">Delhi NCR</option>
                      <option value="Other">Other Indian City</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label htmlFor="contact-order-id" className="text-xs font-bold text-[#333333] block mb-1.5">
                    Order ID (Optional)
                  </label>
                  <input
                    id="contact-order-id"
                    type="text"
                    value={orderId}
                    onChange={(e) => setOrderId(e.target.value)}
                    placeholder="e.g. QP-ORD-98214"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C] bg-white transition-colors"
                  />
                </div>

                <div>
                  <label htmlFor="contact-message" className="text-xs font-bold text-[#333333] block mb-1.5">
                    Message / Details *
                  </label>
                  <textarea
                    id="contact-message"
                    rows={4}
                    required
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="Share your pickup area, order question, partner store details, or B2B inquiry..."
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C] bg-white transition-colors"
                  />
                </div>

                <label className="flex items-center gap-2.5 cursor-pointer select-none p-3.5 rounded-xl border border-[#DDE5ED] bg-[#F9FAFC] hover:border-[#05AC5F] transition-colors">
                  <input
                    type="checkbox"
                    checked={isConsultation}
                    onChange={(e) => setIsConsultation(e.target.checked)}
                    className="w-4 h-4 rounded border-[#DDE5ED] accent-[#05AC5F]"
                  />
                  <span className="text-xs font-semibold text-[#0C0C0C]">
                    Request a direct phone callback from the operations coordinator
                  </span>
                </label>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full py-3.5 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] disabled:opacity-60 text-white font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <span>
                    {isSubmitting
                      ? "Submitting Inquiry..."
                      : isConsultation || inquiryType === "consultation"
                      ? "Request Callback"
                      : "Submit Support Ticket"}
                  </span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>
            )}
          </div>

          {/* Right: Assurances & Official Registered Office */}
          <div className="lg:col-span-5 space-y-5 text-left">
            <div className="rounded-3xl bg-[#F9FAFC] border border-[#DDE5ED] p-6 sm:p-7 space-y-5">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#048A4C] block">
                  REGISTERED OFFICE &amp; GRIEVANCE
                </span>
                <h3 className="text-xl font-bold text-[#0C0C0C] mt-1">
                  QUICKPRESS TECHNOLOGIES PRIVATE LIMITED
                </h3>
              </div>

              <div className="space-y-4 text-sm">
                <div className="flex items-start gap-3">
                  <MapPin className="w-4 h-4 text-[#05AC5F] shrink-0 mt-1" />
                  <div className="text-[#333333] leading-relaxed">
                    C/O Dhani Ram, Jail Road Nagla Baini, Kasganj, Etah, Uttar Pradesh - 207123
                  </div>
                </div>

                <div className="space-y-2.5 pt-1">
                  <div className="rounded-xl bg-white border border-[#DDE5ED] px-3.5 py-2.5 flex items-center justify-between gap-3">
                    <span className="text-[11px] font-semibold text-[#666666] shrink-0">CIN</span>
                    <span className="text-xs font-bold text-[#0C0C0C] tabular-nums whitespace-nowrap">
                      U96010UW2026PTC259787
                    </span>
                  </div>
                  <div className="rounded-xl bg-white border border-[#DDE5ED] px-3.5 py-2.5 flex items-center justify-between gap-3">
                    <span className="text-[11px] font-semibold text-[#666666] shrink-0">GSTIN</span>
                    <span className="text-xs font-bold text-[#0C0C0C] tabular-nums whitespace-nowrap">
                      09AABCQ3390H1ZA
                    </span>
                  </div>
                </div>
              </div>

              <div className="pt-4 border-t border-[#DDE5ED] space-y-3">
                <div className="flex items-start gap-3">
                  <ShieldCheck className="w-4 h-4 text-[#048A4C] shrink-0 mt-0.5" />
                  <div>
                    <div className="text-xs font-bold text-[#0C0C0C]">OTP Bag Tagging &amp; Digital Invoices</div>
                    <p className="text-xs text-[#4B5563] mt-0.5 leading-relaxed">
                      Every order includes separate bag tagging, verified doorstep OTP handover, and clear GST invoices.
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <Clock className="w-4 h-4 text-[#048A4C] shrink-0 mt-0.5" />
                  <div>
                    <div className="text-xs font-bold text-[#0C0C0C]">48-Hour Grievance Resolution</div>
                    <p className="text-xs text-[#4B5563] mt-0.5 leading-relaxed">
                      Order escalations and quality claims are tracked by ticket ID and settled transparently.
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div className="rounded-3xl bg-white border border-[#DDE5ED] p-6 space-y-3">
              <div className="text-sm font-bold text-[#0C0C0C]">Partner or Corporate Queries?</div>
              <p className="text-xs text-[#4B5563] leading-relaxed">
                Onboard your local laundry store or set up scheduled commercial garment care with monthly billing.
              </p>
              <div className="flex flex-wrap gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => onOpenModal("partner")}
                  className="px-4 py-2.5 rounded-xl bg-[#0C0C0C] hover:bg-[#1F2937] text-white text-xs font-bold transition-colors cursor-pointer"
                >
                  Partner Registration
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate("b2b-partner")}
                  className="px-4 py-2.5 rounded-xl bg-[#F9FAFC] border border-[#DDE5ED] hover:border-[#05AC5F] text-[#0C0C0C] text-xs font-bold transition-colors cursor-pointer"
                >
                  B2B Solutions
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ─── 4. Clean FAQ Accordion ──────────────────────────────────────────── */}
      <section className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
        <div className="text-center mb-8 space-y-2">
          <span className="text-xs font-bold tracking-[0.2em] uppercase text-[#048A4C] block">
            COMMON QUESTIONS
          </span>
          <h2 className="text-3xl sm:text-4xl font-bold tracking-[-0.03em] text-[#0C0C0C]">
            Quick answers before you write in
          </h2>
        </div>

        <div className="space-y-3 text-left">
          {FAQS.map((faq, idx) => {
            const isOpen = openFaqIndex === idx;
            return (
              <div
                key={faq.q}
                className="rounded-2xl border border-[#DDE5ED] bg-white overflow-hidden transition-colors"
              >
                <button
                  type="button"
                  onClick={() => setOpenFaqIndex(isOpen ? null : idx)}
                  className="w-full px-5 py-4 text-left flex items-center justify-between gap-4 cursor-pointer"
                >
                  <span className="text-sm font-bold text-[#0C0C0C]">{faq.q}</span>
                  <ChevronDown
                    className={`w-4 h-4 text-[#4B5563] shrink-0 transition-transform duration-200 ${
                      isOpen ? "rotate-180 text-[#05AC5F]" : ""
                    }`}
                  />
                </button>
                <AnimatePresence initial={false}>
                  {isOpen && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                      className="overflow-hidden"
                    >
                      <div className="px-5 pb-4 pt-1 text-sm text-[#4B5563] leading-relaxed border-t border-[#F4F7F9]">
                        {faq.a}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
        </div>
      </section>

      {/* ─── 5. Closing Mint Support Strip ───────────────────────────────────── */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-12">
        <div
          className="rounded-3xl p-8 sm:p-12 text-center space-y-5 border border-[#BFE3CE]"
          style={{ background: "linear-gradient(135deg, #E8F5EE 0%, #C5E5D2 100%)" }}
        >
          <span className="text-xs font-bold tracking-[0.2em] uppercase text-[#048A4C] block">
            URGENT PICKUP HELP
          </span>
          <h2 className="text-2xl sm:text-4xl font-bold tracking-[-0.03em] text-[#0C0C0C] max-w-2xl mx-auto">
            Need immediate help with an ongoing pickup or drop?
          </h2>
          <p className="text-sm sm:text-base text-[#1C1C1C] max-w-xl mx-auto">
            Connect directly with the Kasganj operations desk by phone or WhatsApp during active service hours.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <button
              type="button"
              onClick={handleDialSupport}
              disabled={isDialing}
              className="px-6 py-3.5 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] text-white font-bold text-sm inline-flex items-center gap-2 transition-colors cursor-pointer"
            >
              <Phone className="w-4 h-4" />
              <span>{isDialing ? "Dialing..." : "Call Support Helpline"}</span>
            </button>
            <button
              type="button"
              onClick={() =>
                handleOpenWhatsApp("Hi QuickPress Support, I need urgent help with my order.")
              }
              className="px-6 py-3.5 rounded-xl bg-white hover:bg-[#F9FAFC] text-[#0C0C0C] border border-[#DDE5ED] font-bold text-sm inline-flex items-center gap-2 transition-colors cursor-pointer"
            >
              <MessageCircle className="w-4 h-4 text-[#05AC5F]" />
              <span>Chat on WhatsApp</span>
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}

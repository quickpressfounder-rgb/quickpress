import React, { useState, useEffect } from "react";
import { motion } from "framer-motion";
import {
  ArrowLeft,
  ArrowRight,
  Phone,
  Mail,
  Check,
  Copy,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";
import { apiUrl } from "@/utils/api";
import { PageType, ModalType } from "@/types";
import { FormConsentCheckbox } from "@/components/FormConsentCheckbox";
import {
  SupportChannels,
  fetchSupportChannels,
  dialSupportHelpline,
} from "@/utils/supportContact";

const BUSINESS_PILLARS = [
  {
    number: "01",
    highlight: "Asset-Light Marketplace",
    sublabel: "Zero Factory CapEx",
    title: "Partner-First Fulfillment Network",
    desc: "QuickPress aggregates existing vetted local laundromats onto a single digital ordering and dispatch system without spending capital on company-owned wash plants.",
  },
  {
    number: "02",
    highlight: "High Repeat Utility",
    sublabel: "Everyday Household Need",
    title: "Recurring Weekly Laundry Demand",
    desc: "Wash & fold, steam ironing, and dry cleaning are recurring weekly needs across families, working professionals, and hostel students in growing Indian cities.",
  },
  {
    number: "03",
    highlight: "Compact ≤ 8 km Pods",
    sublabel: "3-App Synced Dispatch",
    title: "Disciplined Hyperlocal Operations",
    desc: "Short pickup zones paired with a 0%-commission Delivery Captain fleet, OTP bag tagging, and automated SAC 9997 GST settlements keep operations clean and scalable.",
  },
];

const STATUTORY_ROWS = [
  { label: "Legal Entity", value: "QUICKPRESS TECHNOLOGIES PRIVATE LIMITED" },
  { label: "CIN", value: "U96010UW2026PTC259787" },
  { label: "GSTIN", value: "09AABCQ3390H1ZA" },
  { label: "Jurisdiction", value: "Registrar of Companies, Kanpur (UP)" },
  { label: "Headquarters", value: "Kasganj, Uttar Pradesh - 207123" },
  { label: "Business Model", value: "Marketplace & Garment Logistics Platform" },
];

export function InvestorRelationsPage({
  onNavigate,
}: {
  onNavigate: (page: PageType) => void;
  onOpenModal?: (type: ModalType) => void;
}) {
  const [investorName, setInvestorName] = useState("");
  const [investorFirm, setInvestorFirm] = useState("");
  const [investorEmail, setInvestorEmail] = useState("");
  const [investorPhone, setInvestorPhone] = useState("");
  const [inquiryType, setInquiryType] = useState("data_room");
  const [message, setMessage] = useState("");
  const [isConsultation, setIsConsultation] = useState(true);
  const [hasConsent, setHasConsent] = useState(false);
  const [formError, setFormError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submittedTicket, setSubmittedTicket] = useState<string | null>(null);
  const [copiedTicket, setCopiedTicket] = useState(false);
  const [supportChannels, setSupportChannels] = useState<SupportChannels | null>(null);
  const [isDialing, setIsDialing] = useState(false);

  useEffect(() => {
    let active = true;
    fetchSupportChannels().then((channels) => {
      if (active && channels) setSupportChannels(channels);
    });
    return () => {
      active = false;
    };
  }, []);

  const handleDialDesk = async () => {
    setIsDialing(true);
    try {
      const updated = await dialSupportHelpline(supportChannels);
      if (updated) setSupportChannels(updated);
    } finally {
      setIsDialing(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");

    const trimmedName = investorName.trim();
    const trimmedFirm = investorFirm.trim();
    const trimmedEmail = investorEmail.trim();
    const cleanedPhone = investorPhone.replace(/\D/g, "");

    if (!trimmedName || !trimmedFirm || !trimmedEmail || cleanedPhone.length < 10) {
      setFormError(
        "Please fill in your full name, investment firm, institutional email, and a 10-digit phone number."
      );
      return;
    }
    if (!hasConsent) {
      setFormError("Please tick the consent checkbox before submitting your request.");
      return;
    }

    setIsSubmitting(true);
    let ticketCode = `QP-INV-${Math.floor(100000 + Math.random() * 900000)}`;

    const payload = {
      fullName: `${trimmedName} (${trimmedFirm})`,
      phone: cleanedPhone,
      email: trimmedEmail,
      inquiryType: "investor",
      city: "Institutional Desk",
      details: `Inquiry: ${inquiryType} | Firm: ${trimmedFirm}`,
      message: message.trim() || `Investor inquiry for ${inquiryType}`,
      isConsultation,
      consentAccepted: true,
      sourcePage: "investor_relations_page",
    };

    try {
      const res = await fetch(apiUrl("/api/public/contact-inquiries"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        const data = await res.json();
        ticketCode = data.inquiryId || ticketCode;
      }
    } catch {
      // Offline fallback cached locally below
    } finally {
      try {
        const cached = JSON.parse(localStorage.getItem("qp_submitted_contact_inquiries") || "[]");
        cached.unshift({ ...payload, id: ticketCode, _id: ticketCode });
        localStorage.setItem("qp_submitted_contact_inquiries", JSON.stringify(cached.slice(0, 50)));
      } catch {
        /* ignore */
      }
      setSubmittedTicket(ticketCode);
      setIsSubmitting(false);
    }
  };

  const handleCopyTicket = () => {
    if (!submittedTicket) return;
    navigator.clipboard
      ?.writeText(submittedTicket)
      .then(() => {
        setCopiedTicket(true);
        setTimeout(() => setCopiedTicket(false), 2000);
      })
      .catch(() => {});
  };

  const handleReset = () => {
    setSubmittedTicket(null);
    setFormError("");
    setInvestorName("");
    setInvestorFirm("");
    setInvestorEmail("");
    setInvestorPhone("");
    setMessage("");
  };

  return (
    <div className="pt-8 sm:pt-12 pb-20 bg-white text-[#0C0C0C] font-sans overflow-x-clip">
      {/* Subtle inline back navigation */}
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
          Investor Relations
        </span>
      </div>

      {/* ─── 1. Clean Editorial Hero (No Glow, No Pulsing Badge) ─────────────── */}
      <section className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-12 text-center">
        <div className="space-y-5">
          <span className="text-xs font-bold tracking-[0.2em] uppercase text-[#048A4C] block">
            INVESTOR RELATIONS • QUICKPRESS TECHNOLOGIES
          </span>
          <motion.h1
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
            className="text-4xl sm:text-6xl font-bold tracking-[-0.04em] leading-[1.06] text-[#0C0C0C]"
          >
            Organizing everyday garment care{" "}
            <span className="text-[#05AC5F]">without factory overhead.</span>
          </motion.h1>
          <p className="text-base sm:text-lg text-[#4B5563] max-w-2xl mx-auto leading-relaxed">
            QuickPress operates an asset-light marketplace connecting households, vetted local laundromats, and delivery Captains with automated GST settlements and full ledger transparency.
          </p>

          <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
            <a
              href="#meeting-form"
              className="px-6 py-3.5 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] text-white font-bold text-sm inline-flex items-center gap-2 transition-colors cursor-pointer"
            >
              <span>Request Investor Briefing</span>
              <ArrowRight className="w-4 h-4" />
            </a>
            <button
              type="button"
              onClick={() => onNavigate("who-we-are")}
              className="px-6 py-3.5 rounded-xl bg-white hover:bg-[#F9FAFC] border border-[#DDE5ED] hover:border-[#05AC5F] text-[#0C0C0C] font-bold text-sm transition-colors cursor-pointer"
            >
              See How QuickPress Works
            </button>
          </div>
        </div>
      </section>

      {/* ─── 2. Operating Pillars (Clean Daylight Cards) ────────────────────── */}
      <section className="py-14 bg-[#F9FAFC] border-y border-[#DDE5ED]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl mb-8 space-y-2 text-left">
            <span className="text-xs font-bold tracking-[0.2em] uppercase text-[#048A4C] block">
              OPERATING MODEL
            </span>
            <h2 className="text-3xl sm:text-4xl font-bold tracking-[-0.03em] text-[#0C0C0C]">
              Asset-light marketplace structure built for scale
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5 text-left">
            {BUSINESS_PILLARS.map((item) => (
              <div
                key={item.number}
                className="rounded-3xl bg-white border border-[#DDE5ED] p-7 space-y-3 flex flex-col justify-between"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold tracking-widest text-[#048A4C]">
                      {item.number}
                    </span>
                    <span className="text-[11px] font-semibold text-[#666666]">
                      {item.sublabel}
                    </span>
                  </div>
                  <div className="text-xl font-bold text-[#05AC5F]">{item.highlight}</div>
                  <h3 className="font-accent text-xl font-bold text-[#0C0C0C]">
                    {item.title}
                  </h3>
                  <p className="text-sm text-[#4B5563] leading-relaxed">{item.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ─── 3. Statutory Profile & Governance ───────────────────────────────── */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-14 space-y-8 text-left">
        <div className="rounded-3xl bg-white border border-[#DDE5ED] p-6 sm:p-9 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#DDE5ED]">
            <div>
              <span className="text-xs font-bold tracking-wider uppercase text-[#048A4C] block">
                STATUTORY CORPORATE PROFILE
              </span>
              <h2 className="text-xl sm:text-2xl font-bold text-[#0C0C0C] mt-1">
                QUICKPRESS TECHNOLOGIES PRIVATE LIMITED
              </h2>
            </div>
            <span className="text-xs font-medium text-[#666666]">
              Incorporated under Companies Act, 2013
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {STATUTORY_ROWS.map((row) => (
              <div
                key={row.label}
                className="rounded-2xl bg-[#F9FAFC] border border-[#DDE5ED] px-4 py-3.5 space-y-1"
              >
                <div className="text-[11px] font-semibold text-[#666666]">{row.label}</div>
                <div className="text-xs sm:text-sm font-bold text-[#0C0C0C] tabular-nums break-words">
                  {row.value}
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
            <div className="rounded-2xl bg-[#F9FAFC] border border-[#DDE5ED] p-5 space-y-3">
              <div className="text-xs font-bold uppercase tracking-wider text-[#048A4C]">
                Secretarial &amp; Investor Desk
              </div>
              <p className="text-xs sm:text-sm text-[#4B5563] leading-relaxed">
                For statutory filings, share capital inquiries, or institutional diligence requests:
              </p>
              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <a
                  href="mailto:official.quickpress@gmail.com"
                  className="px-3.5 py-2 rounded-xl bg-white border border-[#DDE5ED] hover:border-[#05AC5F] text-xs font-bold text-[#0C0C0C] inline-flex items-center gap-1.5 transition-colors"
                >
                  <Mail className="w-3.5 h-3.5 text-[#05AC5F]" />
                  <span>official.quickpress@gmail.com</span>
                </a>
                <button
                  type="button"
                  onClick={handleDialDesk}
                  disabled={isDialing}
                  className="px-3.5 py-2 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Phone className="w-3.5 h-3.5" />
                  <span>{isDialing ? "Connecting..." : "Call Investor Desk"}</span>
                </button>
              </div>
            </div>

            <div className="rounded-2xl bg-[#F9FAFC] border border-[#DDE5ED] p-5 space-y-2.5">
              <div className="text-xs font-bold uppercase tracking-wider text-[#048A4C]">
                Tax &amp; Accounting Compliance
              </div>
              <p className="text-xs sm:text-sm text-[#4B5563] leading-relaxed">
                Platform accounts maintain double-entry ledgers with automated Sec 194-O TDS, Sec 52 GST TCS, and SAC 9997 invoice records aligned with Indian statutory standards.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* ─── 4. Request Briefing / Data Room Form ──────────────────────────── */}
      <section id="meeting-form" className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 pt-12 text-left">
        <div className="rounded-3xl bg-white border border-[#DDE5ED] p-6 sm:p-10 shadow-xs space-y-6">
          <div>
            <span className="text-xs font-bold tracking-wider uppercase text-[#048A4C] block">
              INSTITUTIONAL INVESTOR DESK
            </span>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-[-0.03em] text-[#0C0C0C] mt-1">
              Request Management Briefing or Data Room Access
            </h2>
            <p className="text-sm text-[#4B5563] mt-1">
              Venture funds, angel groups, and family offices can submit credentials below to schedule an introductory call with founder Himanshu Pal.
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
                <h3 className="text-xl font-bold text-[#0C0C0C]">Briefing Request Logged</h3>
                <p className="text-sm text-[#333333] max-w-md mx-auto">
                  Thank you, <strong>{investorName}</strong> ({investorFirm}). Our team will verify details and reply to <strong>{investorEmail}</strong>.
                </p>
              </div>

              <button
                type="button"
                onClick={handleCopyTicket}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white border border-[#DDE5ED] hover:border-[#05AC5F] text-sm font-bold text-[#0C0C0C] cursor-pointer transition-colors"
              >
                <span>Reference: {submittedTicket}</span>
                {copiedTicket ? (
                  <CheckCircle2 className="w-4 h-4 text-[#05AC5F]" />
                ) : (
                  <Copy className="w-4 h-4 text-[#666666]" />
                )}
              </button>

              <div>
                <button
                  type="button"
                  onClick={handleReset}
                  className="px-5 py-2.5 rounded-xl bg-white border border-[#DDE5ED] hover:border-[#05AC5F] text-[#0C0C0C] font-bold text-xs cursor-pointer transition-colors"
                >
                  Submit Another Request
                </button>
              </div>
            </motion.div>
          ) : (
            <form onSubmit={handleSubmit} noValidate className="space-y-4">
              {formError && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-xs font-semibold text-rose-700 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="inv-name" className="text-xs font-bold text-[#333333] block mb-1.5">
                    Your Name *
                  </label>
                  <input
                    id="inv-name"
                    type="text"
                    required
                    value={investorName}
                    onChange={(e) => setInvestorName(e.target.value)}
                    placeholder="e.g. Priya Nair"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C] bg-white transition-colors"
                  />
                </div>
                <div>
                  <label htmlFor="inv-firm" className="text-xs font-bold text-[#333333] block mb-1.5">
                    Firm / Angel Network *
                  </label>
                  <input
                    id="inv-firm"
                    type="text"
                    required
                    value={investorFirm}
                    onChange={(e) => setInvestorFirm(e.target.value)}
                    placeholder="e.g. Bharat Seed Fund"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C] bg-white transition-colors"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="inv-email" className="text-xs font-bold text-[#333333] block mb-1.5">
                    Work Email *
                  </label>
                  <input
                    id="inv-email"
                    type="email"
                    required
                    value={investorEmail}
                    onChange={(e) => setInvestorEmail(e.target.value)}
                    placeholder="priya@fund.in"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C] bg-white transition-colors"
                  />
                </div>
                <div>
                  <label htmlFor="inv-phone" className="text-xs font-bold text-[#333333] block mb-1.5">
                    Direct Phone / WhatsApp *
                  </label>
                  <input
                    id="inv-phone"
                    type="tel"
                    required
                    value={investorPhone}
                    onChange={(e) => setInvestorPhone(e.target.value)}
                    placeholder="98111 22334"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C] bg-white transition-colors"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="inv-purpose" className="text-xs font-bold text-[#333333] block mb-1.5">
                  Inquiry Purpose *
                </label>
                <select
                  id="inv-purpose"
                  value={inquiryType}
                  onChange={(e) => setInquiryType(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C] bg-white transition-colors"
                >
                  <option value="data_room">Request Confidential Data Room Access</option>
                  <option value="call">Schedule 30-Min Management Call</option>
                  <option value="site_visit">Kasganj Operations Visit</option>
                  <option value="general">General Investor Inquiry</option>
                </select>
              </div>

              <div>
                <label htmlFor="inv-note" className="text-xs font-bold text-[#333333] block mb-1.5">
                  Brief Note / Fund Thesis (Optional)
                </label>
                <textarea
                  id="inv-note"
                  rows={3}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Share stage focus, check size, or specific questions..."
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
                  Request a 1-on-1 introductory call with the Founder
                </span>
              </label>

              <FormConsentCheckbox
                id="inv-consent"
                checked={hasConsent}
                onChange={setHasConsent}
                hasError={Boolean(formError && !hasConsent)}
              />

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full py-3.5 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] disabled:opacity-60 text-white font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <span>{isSubmitting ? "Submitting Request..." : "Submit Investor Request"}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          )}
        </div>
      </section>
    </div>
  );
}

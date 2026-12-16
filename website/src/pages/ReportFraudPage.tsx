import React, { useState, useEffect } from "react";
import { motion } from "framer-motion";
import {
  ArrowLeft,
  ArrowRight,
  Phone,
  MessageCircle,
  Check,
  Copy,
  CheckCircle2,
  AlertCircle,
  Upload,
  X,
} from "lucide-react";
import { PageType, ModalType } from "@/types";
import { apiUrl } from "@/utils/api";
import { FormConsentCheckbox } from "@/components/FormConsentCheckbox";
import {
  SupportChannels,
  fetchSupportChannels,
  dialSupportHelpline,
  openSupportWhatsApp,
} from "@/utils/supportContact";

const MAX_EVIDENCE_SIZE_BYTES = Math.floor(1.5 * 1024 * 1024); // Keeps base64 payload under 2 MB API limit
const ALLOWED_EVIDENCE_TYPES = ["image/jpeg", "image/jpg", "image/png", "image/webp"];

const SAFETY_ADVISORIES = [
  {
    number: "01",
    title: "Zero Recruitment or Deposit Fees",
    desc: "QuickPress never charges registration fees, training charges, security deposits, or uniform fees from delivery captains or partner applicants. Any upfront payment request is fraudulent.",
  },
  {
    number: "02",
    title: "Never Scan Unknown Payment QR Codes",
    desc: "Scanning a UPI QR code only approves outgoing payments — it never deposits cashback or refunds. Reject unknown WhatsApp links or QR requests claiming to process an order refund.",
  },
  {
    number: "03",
    title: "Verify Official QuickPress Domains",
    desc: "Authentic communications come strictly from @withquickpress.com, @quickpress.in, or official.quickpress@gmail.com. Cross-check support numbers inside the official app or website.",
  },
];

export function ReportFraudPage({
  onNavigate,
}: {
  onNavigate: (page: PageType) => void;
  onOpenModal?: (type: ModalType) => void;
}) {
  const [reporterName, setReporterName] = useState("");
  const [reporterPhone, setReporterPhone] = useState("");
  const [reporterEmail, setReporterEmail] = useState("");
  const [scamCategory, setScamCategory] = useState("payment_scam");
  const [suspectInfo, setSuspectInfo] = useState("");
  const [incidentDate, setIncidentDate] = useState("");
  const [description, setDescription] = useState("");
  const [evidenceUrl, setEvidenceUrl] = useState("");
  const [evidenceFileName, setEvidenceFileName] = useState("");
  const [evidencePreview, setEvidencePreview] = useState<string | null>(null);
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

  const handleDialGrievance = async () => {
    setIsDialing(true);
    try {
      const updated = await dialSupportHelpline(supportChannels);
      if (updated) setSupportChannels(updated);
    } finally {
      setIsDialing(false);
    }
  };

  const handleOpenWhatsApp = async (prefillText: string) => {
    const updated = await openSupportWhatsApp(prefillText, supportChannels);
    if (updated) setSupportChannels(updated);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFormError("");

    if (!ALLOWED_EVIDENCE_TYPES.includes(file.type.toLowerCase())) {
      setFormError("Please upload a valid JPG, PNG, or WEBP image screenshot.");
      e.target.value = "";
      return;
    }

    if (file.size > MAX_EVIDENCE_SIZE_BYTES) {
      const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
      setFormError(
        `Selected image is ${sizeMb} MB. Please upload proof under 1.5 MB.`
      );
      e.target.value = "";
      return;
    }

    setEvidenceFileName(file.name);
    const reader = new FileReader();
    reader.onloadend = () => {
      const base64 = reader.result as string;
      setEvidenceUrl(base64);
      setEvidencePreview(base64);
    };
    reader.readAsDataURL(file);
  };

  const handleClearEvidence = () => {
    setEvidenceUrl("");
    setEvidenceFileName("");
    setEvidencePreview(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");

    const trimmedName = reporterName.trim();
    const cleanedPhone = reporterPhone.replace(/\D/g, "");
    const trimmedSuspect = suspectInfo.trim();
    const trimmedDesc = description.trim();

    if (!trimmedName || cleanedPhone.length < 10 || !trimmedSuspect || trimmedDesc.length < 10) {
      setFormError(
        "Please enter your name, a valid 10-digit phone number, suspect details, and at least 10 characters describing the incident."
      );
      return;
    }
    if (!hasConsent) {
      setFormError("Please tick the consent checkbox before submitting your report.");
      return;
    }

    setIsSubmitting(true);
    let generatedTicket = `QP-FRAUD-${Math.floor(100000 + Math.random() * 900000)}`;

    const payload = {
      reporterName: trimmedName,
      reporterPhone: cleanedPhone,
      reporterEmail: reporterEmail.trim(),
      scamCategory,
      suspectInfo: trimmedSuspect,
      incidentDate: incidentDate || new Date().toISOString().split("T")[0],
      description: trimmedDesc,
      evidenceUrl,
      isConsultation,
      consentAccepted: true,
      sourcePage: "report_fraud_page",
      status: "pending",
      createdAt: new Date().toISOString(),
    };

    try {
      const res = await fetch(apiUrl("/api/public/fraud-reports"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        const data = await res.json();
        generatedTicket = data.ticketId || generatedTicket;
      }
    } catch {
      // Local fallback cache below when offline
    } finally {
      try {
        const cached = JSON.parse(localStorage.getItem("qp_submitted_fraud_reports") || "[]");
        cached.unshift({ ...payload, id: generatedTicket, _id: generatedTicket });
        localStorage.setItem("qp_submitted_fraud_reports", JSON.stringify(cached.slice(0, 50)));
      } catch {
        /* ignore storage failures */
      }

      setSubmittedTicket(generatedTicket);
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

  const handleResetReport = () => {
    setSubmittedTicket(null);
    setFormError("");
    setReporterName("");
    setReporterPhone("");
    setReporterEmail("");
    setDescription("");
    setSuspectInfo("");
    handleClearEvidence();
  };

  return (
    <div className="pt-8 sm:pt-12 pb-20 bg-white text-[#0C0C0C] font-sans overflow-x-clip">
      {/* Subtle inline back navigation since top header is removed */}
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
          Vigilance &amp; Safety
        </span>
      </div>

      {/* ─── 1. Clean Editorial Hero (No Badges, No Blur Glow, No AI Icons) ──── */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-4 pb-12">
        <div className="max-w-3xl space-y-4 text-left">
          <span className="text-xs font-bold tracking-[0.2em] uppercase text-[#048A4C] block">
            SECURITY &amp; VIGILANCE DESK
          </span>
          <motion.h1
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
            className="text-4xl sm:text-6xl font-bold tracking-[-0.04em] leading-[1.06] text-[#0C0C0C]"
          >
            Report fraud, impersonation{" "}
            <span className="text-[#DC2626]">or suspicious links.</span>
          </motion.h1>
          <p className="text-base sm:text-lg text-[#4B5563] leading-relaxed">
            QuickPress enforces strict zero-tolerance against fake job offers, unauthorized UPI QR requests, and impersonation. Log suspicious activity below for immediate vigilance review.
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <a
              href="tel:1930"
              className="px-5 py-3 rounded-xl bg-[#F9FAFC] hover:bg-white border border-[#DDE5ED] hover:border-[#DC2626] text-xs font-bold text-[#0C0C0C] inline-flex items-center gap-2 transition-colors cursor-pointer"
            >
              <Phone className="w-3.5 h-3.5 text-[#DC2626]" />
              <span>National Cyber Crime Helpline: 1930</span>
            </a>
            <button
              type="button"
              onClick={handleDialGrievance}
              disabled={isDialing}
              className="px-5 py-3 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] text-white text-xs font-bold inline-flex items-center gap-2 transition-colors cursor-pointer"
            >
              <Phone className="w-3.5 h-3.5" />
              <span>{isDialing ? "Connecting..." : "Call Grievance Desk"}</span>
            </button>
          </div>
        </div>
      </section>

      {/* ─── 2. Plain Editorial Safety Advisories (Zero AI Icons / Zero Emoji) ─ */}
      <section className="py-12 bg-[#F9FAFC] border-y border-[#DDE5ED]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5 text-left">
            {SAFETY_ADVISORIES.map((item) => (
              <div
                key={item.number}
                className="rounded-3xl bg-white border border-[#DDE5ED] p-7 space-y-3"
              >
                <span className="text-xs font-bold tracking-widest text-[#048A4C] block">
                  {item.number}
                </span>
                <h2 className="font-accent text-xl font-bold text-[#0C0C0C]">
                  {item.title}
                </h2>
                <p className="text-sm text-[#4B5563] leading-relaxed">
                  {item.desc}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ─── 3. Incident Report Form + Official Channels Split ──────────────── */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-14">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start text-left">
          {/* Left: Fraud Reporting Form */}
          <div className="lg:col-span-7 rounded-3xl bg-white border border-[#DDE5ED] p-6 sm:p-9 shadow-xs space-y-6">
            <div>
              <span className="text-xs font-bold tracking-wider uppercase text-[#DC2626] block">
                INCIDENT REPORTING FORM
              </span>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-[-0.03em] text-[#0C0C0C] mt-1">
                Submit incident &amp; evidence details
              </h2>
              <p className="text-sm text-[#4B5563] mt-1">
                Reports are logged directly with the QuickPress vigilance team and cyber response desk.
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
                  <h3 className="text-xl font-bold text-[#0C0C0C]">
                    Incident report registered
                  </h3>
                  <p className="text-sm text-[#333333] max-w-md mx-auto">
                    Thank you, <strong>{reporterName}</strong>. Our vigilance officer will review the details and contact <strong>{reporterPhone}</strong> if further evidence is needed.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleCopyTicket}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white border border-[#DDE5ED] hover:border-[#05AC5F] text-sm font-bold text-[#0C0C0C] cursor-pointer transition-colors"
                >
                  <span>Docket: {submittedTicket}</span>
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
                        `Hi QuickPress Vigilance Team, following up on fraud docket ${submittedTicket}. Reporter: ${reporterName}`
                      )
                    }
                    className="px-5 py-3 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] text-white font-bold text-xs inline-flex items-center gap-2 transition-colors cursor-pointer"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>Escalate on WhatsApp</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleResetReport}
                    className="px-5 py-3 rounded-xl bg-white border border-[#DDE5ED] hover:border-[#05AC5F] text-[#0C0C0C] font-bold text-xs transition-colors cursor-pointer"
                  >
                    Submit Another Report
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
                  <label htmlFor="fraud-category" className="text-xs font-bold text-[#333333] block mb-1.5">
                    Fraud Category *
                  </label>
                  <select
                    id="fraud-category"
                    value={scamCategory}
                    onChange={(e) => setScamCategory(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C] bg-white transition-colors"
                  >
                    <option value="payment_scam">Payment QR Code / Phishing Link Scam</option>
                    <option value="fake_job">Fake Recruitment / Job Offer Fee Demand</option>
                    <option value="impersonation">Impersonation of QuickPress Team or Founder</option>
                    <option value="rider_overcharge">Overcharging or Unauthorized Cash Collection</option>
                    <option value="fake_partner">Fake Store / Unauthorized Franchise Agent</option>
                    <option value="other">Other Fraud or Security Issue</option>
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="fraud-reporter-name" className="text-xs font-bold text-[#333333] block mb-1.5">
                      Your Full Name *
                    </label>
                    <input
                      id="fraud-reporter-name"
                      type="text"
                      required
                      value={reporterName}
                      onChange={(e) => setReporterName(e.target.value)}
                      placeholder="e.g. Ankit Verma"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C] bg-white transition-colors"
                    />
                  </div>
                  <div>
                    <label htmlFor="fraud-reporter-phone" className="text-xs font-bold text-[#333333] block mb-1.5">
                      Your Phone Number *
                    </label>
                    <input
                      id="fraud-reporter-phone"
                      type="tel"
                      required
                      value={reporterPhone}
                      onChange={(e) => setReporterPhone(e.target.value)}
                      placeholder="98765 43210"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C] bg-white transition-colors"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="fraud-reporter-email" className="text-xs font-bold text-[#333333] block mb-1.5">
                    Your Email Address (Optional)
                  </label>
                  <input
                    id="fraud-reporter-email"
                    type="email"
                    value={reporterEmail}
                    onChange={(e) => setReporterEmail(e.target.value)}
                    placeholder="name@example.com"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C] bg-white transition-colors"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="fraud-suspect-info" className="text-xs font-bold text-[#333333] block mb-1.5">
                      Suspect Phone / UPI ID / URL *
                    </label>
                    <input
                      id="fraud-suspect-info"
                      type="text"
                      required
                      value={suspectInfo}
                      onChange={(e) => setSuspectInfo(e.target.value)}
                      placeholder="e.g. suspect@upi or fake link"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C] bg-white transition-colors"
                    />
                  </div>
                  <div>
                    <label htmlFor="fraud-incident-date" className="text-xs font-bold text-[#333333] block mb-1.5">
                      Date of Incident
                    </label>
                    <input
                      id="fraud-incident-date"
                      type="date"
                      value={incidentDate}
                      onChange={(e) => setIncidentDate(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C] bg-white transition-colors"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="fraud-description" className="text-xs font-bold text-[#333333] block mb-1.5">
                    Incident Description *
                  </label>
                  <textarea
                    id="fraud-description"
                    rows={4}
                    required
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Describe how contact happened, what was claimed, any money requested, or Order ID involved..."
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C] bg-white transition-colors"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-bold text-[#333333]">
                      Screenshot or Payment Proof (Optional)
                    </label>
                    <span className="text-[11px] font-medium text-[#666666]">
                      Max 1.5 MB • JPG, PNG, WEBP
                    </span>
                  </div>
                  <label className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl border border-dashed border-[#DDE5ED] hover:border-[#05AC5F] bg-[#F9FAFC] cursor-pointer transition-colors">
                    <span className="inline-flex items-center gap-2 text-xs font-semibold text-[#333333] truncate">
                      <Upload className="w-4 h-4 text-[#05AC5F] shrink-0" />
                      <span className="truncate">
                        {evidenceFileName || "Upload screenshot or chat log (up to 1.5 MB)"}
                      </span>
                    </span>
                    <span className="text-xs font-bold text-[#048A4C] shrink-0">Browse</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handleFileUpload}
                      className="hidden"
                    />
                  </label>

                  {evidencePreview && (
                    <div className="mt-3 p-3 rounded-2xl border border-[#DDE5ED] bg-[#F9FAFC] max-w-xs space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-[#048A4C]">Proof attached</span>
                        <button
                          type="button"
                          onClick={handleClearEvidence}
                          className="text-xs text-[#666666] hover:text-[#DC2626] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" /> Remove
                        </button>
                      </div>
                      <img
                        src={evidencePreview}
                        alt="Uploaded fraud evidence preview"
                        className="w-full h-auto rounded-xl object-contain max-h-44 bg-white"
                      />
                    </div>
                  )}
                </div>

                <label className="flex items-center gap-2.5 cursor-pointer select-none p-3.5 rounded-xl border border-[#DDE5ED] bg-[#F9FAFC] hover:border-[#05AC5F] transition-colors">
                  <input
                    type="checkbox"
                    checked={isConsultation}
                    onChange={(e) => setIsConsultation(e.target.checked)}
                    className="w-4 h-4 rounded border-[#DDE5ED] accent-[#05AC5F]"
                  />
                  <span className="text-xs font-semibold text-[#0C0C0C]">
                    Request a direct verification call from the QuickPress Vigilance Officer
                  </span>
                </label>

                <FormConsentCheckbox
                  id="fraud-consent"
                  checked={hasConsent}
                  onChange={setHasConsent}
                  hasError={Boolean(formError && !hasConsent)}
                  label="I agree to QuickPress Terms & Privacy Policy and consent to sharing these details with the QuickPress vigilance team."
                />

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full py-3.5 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] disabled:opacity-60 text-white font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <span>{isSubmitting ? "Submitting Report..." : "Submit Fraud Report"}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>
            )}
          </div>

          {/* Right: Vigilance Governance & Legal Desk */}
          <div className="lg:col-span-5 space-y-5">
            <div className="rounded-3xl bg-[#F9FAFC] border border-[#DDE5ED] p-6 sm:p-7 space-y-5">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#048A4C] block">
                  OFFICIAL GRIEVANCE DESK
                </span>
                <h3 className="text-xl font-bold text-[#0C0C0C] mt-1">
                  QUICKPRESS TECHNOLOGIES PRIVATE LIMITED
                </h3>
              </div>

              <div className="space-y-2.5">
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
                <div className="rounded-xl bg-white border border-[#DDE5ED] px-3.5 py-2.5 flex items-center justify-between gap-3">
                  <span className="text-[11px] font-semibold text-[#666666] shrink-0">Email</span>
                  <a
                    href="mailto:official.quickpress@gmail.com"
                    className="text-xs font-bold text-[#048A4C] hover:underline truncate"
                  >
                    official.quickpress@gmail.com
                  </a>
                </div>
              </div>

              <p className="text-xs text-[#4B5563] leading-relaxed">
                Registered Office: C/O Dhani Ram, Jail Road Nagla Baini, Kasganj, Etah, Uttar Pradesh - 207123.
              </p>

              <div className="space-y-2.5 pt-2 border-t border-[#DDE5ED]">
                <button
                  type="button"
                  onClick={handleDialGrievance}
                  disabled={isDialing}
                  className="w-full py-3 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] text-white font-bold text-xs inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Phone className="w-3.5 h-3.5" />
                  <span>{isDialing ? "Connecting..." : "Call Grievance Desk"}</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    handleOpenWhatsApp("Hi QuickPress Vigilance Team, I need to report suspicious activity.")
                  }
                  className="w-full py-3 rounded-xl bg-white border border-[#DDE5ED] hover:border-[#05AC5F] text-[#0C0C0C] font-bold text-xs inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <MessageCircle className="w-3.5 h-3.5 text-[#05AC5F]" />
                  <span>Report on WhatsApp</span>
                </button>
              </div>
            </div>

            <div className="rounded-3xl bg-white border border-[#DDE5ED] p-6 space-y-3">
              <div className="text-sm font-bold text-[#0C0C0C]">
                Need standard order support instead?
              </div>
              <p className="text-xs text-[#4B5563] leading-relaxed">
                For delayed pickups, OTP clarification, or billing questions on a valid order, use our regular support desk.
              </p>
              <button
                type="button"
                onClick={() => onNavigate("contact")}
                className="px-4 py-2.5 rounded-xl bg-[#F9FAFC] border border-[#DDE5ED] hover:border-[#05AC5F] text-xs font-bold text-[#0C0C0C] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <span>Go to Contact Support</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

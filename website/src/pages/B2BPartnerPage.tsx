import React, { useState, useEffect } from "react";
import { motion } from "framer-motion";
import {
  Building2,
  Truck,
  Receipt,
  ShieldCheck,
  Check,
  Copy,
  CheckCircle2,
  Phone,
  MessageCircle,
  ArrowRight,
  ArrowLeft,
  Printer,
  AlertCircle,
} from "lucide-react";
import { apiUrl } from "@/utils/api";
import { sanitizeWebsiteError } from "@/utils/error-sanitizer";
import { trackEvent } from "@/utils/analytics";
import { PageType, ModalType, B2BPartnerLead } from "@/types";
import { FormConsentCheckbox } from "@/components/FormConsentCheckbox";
import {
  SupportChannels,
  fetchSupportChannels,
  dialSupportHelpline,
  openSupportWhatsApp,
} from "@/utils/supportContact";

const B2B_CATEGORIES = [
  { id: "Hotels & Hospitality", label: "Hotels, Resorts & Guest Houses" },
  { id: "Hospitals & Healthcare", label: "Clinics & Healthcare Uniforms" },
  { id: "Hostels & Universities", label: "Hostels, PGs & Student Accommodations" },
  { id: "Restaurants & Banquets", label: "Restaurants, Banquets & Caterers" },
  { id: "Salons & Spas", label: "Salons, Spas & Wellness Centers" },
  { id: "Corporate & Commercial", label: "Corporate Offices & Workforces" },
];

const CARE_SERVICES = [
  "Commercial Bed Linen & Bath Towels (Steam Pressed)",
  "Separate Batch Hygiene Wash",
  "Commercial Steam Pressing & Neat Folding",
  "Executive Staff Uniforms & Dry Cleaning",
  "Banquet Tablecloths & Stain Removal",
  "Individual Student Laundry Bags (Hostel / PG)",
];

const STEP_LABELS = [
  { step: 1, label: "Organization" },
  { step: 2, label: "Contact" },
  { step: 3, label: "Bulk Setup" },
  { step: 4, label: "Billing & GST" },
  { step: 5, label: "Trial & Submit" },
];

const INITIAL_SERVICES = [
  CARE_SERVICES[0],
  CARE_SERVICES[2],
];

function createInitialFormState(): B2BPartnerLead {
  return {
    businessName: "",
    category: "Hotels & Hospitality",
    address: "",
    city: "Kasganj",
    pincode: "",
    unitsCount: "1 Location",
    contactName: "",
    designation: "General Manager",
    phone: "",
    whatsapp: "",
    email: "",
    dailyVolume: "150 - 500 kg / day",
    frequency: "Daily 2x (Morning & Evening)",
    services: [...INITIAL_SERVICES],
    sla: "24 Hours Express Turnaround",
    gstin: "",
    pan: "",
    billingModel: "Per Kg Weight Basis",
    creditTerms: "Weekly Invoicing",
    trialRequested: true,
    trialDate: new Date(Date.now() + 86400000 * 2).toISOString().slice(0, 10),
    specialNotes: "",
    isConsultation: true,
  };
}

export function B2BPartnerPage({
  onNavigate,
}: {
  onNavigate: (page: PageType) => void;
  onOpenModal?: (type: ModalType) => void;
}) {
  const [step, setStep] = useState<number>(1);
  const [copied, setCopied] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [submissionSuccess, setSubmissionSuccess] = useState<boolean>(false);
  const [registeredB2BId, setRegisteredB2BId] = useState<string>("");
  const [formData, setFormData] = useState<B2BPartnerLead>(createInitialFormState);
  const [hasConsent, setHasConsent] = useState<boolean>(false);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [supportChannels, setSupportChannels] = useState<SupportChannels | null>(null);
  const [isDialing, setIsDialing] = useState<boolean>(false);

  useEffect(() => {
    let active = true;
    fetchSupportChannels().then((channels) => {
      if (active && channels) setSupportChannels(channels);
    });
    return () => {
      active = false;
    };
  }, []);

  const handleDialB2B = async () => {
    setIsDialing(true);
    try {
      const updated = await dialSupportHelpline(supportChannels);
      if (updated) setSupportChannels(updated);
    } finally {
      setIsDialing(false);
    }
  };

  const handleOpenWhatsAppB2B = async () => {
    const text = `Hello QuickPress Team, we completed B2B Registration for ${formData.businessName} (Ref: ${registeredB2BId}).`;
    const updated = await openSupportWhatsApp(text, supportChannels);
    if (updated) setSupportChannels(updated);
  };

  const handleServiceToggle = (svc: string) => {
    setFormData((prev) => {
      const exists = prev.services.includes(svc);
      return {
        ...prev,
        services: exists
          ? prev.services.filter((s) => s !== svc)
          : [...prev.services, svc],
      };
    });
  };

  const validateStep = (currentStep: number): boolean => {
    const errors: Record<string, string> = {};

    if (currentStep === 1) {
      if (formData.businessName.trim().length < 2) {
        errors.businessName = "Enter your company or property legal name.";
      }
      if (formData.address.trim().length < 3) {
        errors.address = "Enter your full property or facility address.";
      }
      if (formData.city.trim().length < 2) {
        errors.city = "Enter your city name.";
      }
      if (formData.pincode.trim().length < 6) {
        errors.pincode = "Enter a valid 6-digit pincode.";
      }
    }

    if (currentStep === 2) {
      if (formData.contactName.trim().length < 2) {
        errors.contactName = "Enter the primary contact person's name.";
      }
      const cleanPhone = formData.phone.replace(/\D/g, "");
      if (cleanPhone.length !== 10) {
        errors.phone = "Enter a valid 10-digit mobile number.";
      }
      if (!formData.email.trim() || !formData.email.includes("@")) {
        errors.email = "Enter a valid work email for GST invoices.";
      }
    }

    if (currentStep === 3 && formData.services.length === 0) {
      errors.services = "Select at least one bulk fabric care service.";
    }

    if (currentStep === 5 && !hasConsent) {
      errors.consent = "Please tick the consent checkbox before submitting your registration.";
    }

    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleNext = () => {
    if (validateStep(step)) {
      setStep((prev) => Math.min(prev + 1, 5));
      window.scrollTo({ top: 240, behavior: "smooth" });
    }
  };

  const handleBack = () => {
    setFormErrors({});
    setStep((prev) => Math.max(prev - 1, 1));
    window.scrollTo({ top: 240, behavior: "smooth" });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateStep(step)) return;

    setIsSubmitting(true);
    setFormErrors({});

    try {
      const res = await fetch(apiUrl("/api/b2b/register"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...formData, consentAccepted: true, sourcePage: "b2b_partner_page" }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.detail || "Unable to submit B2B onboarding right now.");
      }
      setRegisteredB2BId(data?.b2bId || data?.id || "SUBMITTED");
      setSubmissionSuccess(true);
      trackEvent("generate_lead", {
        lead_type: "b2b_partner_registration",
        city: formData.city || "unspecified",
      });
      window.scrollTo({ top: 120, behavior: "smooth" });
    } catch (err) {
      setFormErrors({
        submit: sanitizeWebsiteError(
          err,
          "Unable to submit B2B application right now. Please retry in a moment."
        ),
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCopyId = () => {
    if (!registeredB2BId) return;
    navigator.clipboard
      ?.writeText(registeredB2BId)
      .then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      })
      .catch(() => {});
  };

  const handleReset = () => {
    setSubmissionSuccess(false);
    setStep(1);
    setFormErrors({});
    setFormData(createInitialFormState());
  };

  const hasErrors = Object.keys(formErrors).length > 0;

  return (
    <div className="pt-5 sm:pt-10 pb-16 sm:pb-20 bg-white text-[#0C0C0C] font-sans overflow-x-clip">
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
          B2B Bulk Care
        </span>
      </div>

      {/* ─── 1. Clean Editorial Hero & Highlight Strip ──────────────────────── */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-4 pb-10">
        <div className="max-w-3xl space-y-4 text-left">
          <span className="text-xs font-bold tracking-[0.2em] uppercase text-[#048A4C] block">
            B2B &amp; COMMERCIAL LAUNDRY
          </span>
          <motion.h1
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
            className="text-4xl sm:text-6xl font-bold tracking-[-0.04em] leading-[1.06] text-[#0C0C0C]"
          >
            Scheduled bulk laundry for{" "}
            <span className="text-[#05AC5F]">hotels, hostels &amp; teams.</span>
          </motion.h1>
          <p className="text-base sm:text-lg text-[#4B5563] leading-relaxed">
            Set up daily or weekly commercial linen pickup with separate batch washing, OTP bag tagging, and formal monthly SAC 9997 GST invoices.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 pt-8 text-left">
          {[
            { icon: ShieldCheck, title: "Separate Batch QA", sub: "Dedicated tagging per property" },
            { icon: Truck, title: "Scheduled Pickups", sub: "Daily or alternate-day slots" },
            { icon: Receipt, title: "Monthly GST Billing", sub: "18% ITC-ready tax invoices" },
            { icon: Building2, title: "25–50 kg Sample Trial", sub: "Test quality before contract" },
          ].map((card) => {
            const Icon = card.icon;
            return (
              <div
                key={card.title}
                className="rounded-2xl bg-[#F9FAFC] border border-[#DDE5ED] p-4 flex items-center gap-3.5"
              >
                <div className="w-10 h-10 rounded-xl bg-[#E8F5EE] text-[#048A4C] flex items-center justify-center shrink-0">
                  <Icon className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[#0C0C0C] truncate">{card.title}</div>
                  <div className="text-xs text-[#666666] truncate">{card.sub}</div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* ─── 2. Multi-Step B2B Onboarding Wizard ─────────────────────────────── */}
      <section className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 pt-2">
        {!submissionSuccess ? (
          <div className="rounded-3xl bg-white border border-[#DDE5ED] shadow-xs overflow-hidden text-left">
            {/* Wizard Header Bar */}
            <div className="bg-[#F9FAFC] border-b border-[#DDE5ED] px-6 py-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-sm font-bold text-[#0C0C0C]">
                  Commercial Onboarding Form
                </div>
                <div className="text-xs text-[#666666]">
                  QUICKPRESS TECHNOLOGIES PRIVATE LIMITED • B2B Desk
                </div>
              </div>
              <span className="px-3 py-1 rounded-full bg-[#E8F5EE] text-[#048A4C] text-xs font-bold">
                Step {step} of 5
              </span>
            </div>

            {/* Clean Step Indicator */}
            <div className="sm:hidden px-4 py-2 bg-[#E8F5EE]/70 border-b border-[#DDE5ED] flex items-center justify-between text-xs font-bold text-[#048A4C]">
              <span>
                Step {step}: {STEP_LABELS.find((s) => s.step === step)?.label}
              </span>
              <span className="text-[#666666] font-medium">{step} / 5</span>
            </div>
            <div className="grid grid-cols-5 border-b border-[#DDE5ED] bg-[#F9FAFC] text-center text-xs">
              {STEP_LABELS.map((item) => {
                const isCurrent = step === item.step;
                const isDone = step > item.step;
                return (
                  <button
                    key={item.step}
                    type="button"
                    onClick={() => {
                      if (item.step < step) {
                        setFormErrors({});
                        setStep(item.step);
                      }
                    }}
                    disabled={item.step > step}
                    className={`py-3 px-2 border-r last:border-r-0 border-[#DDE5ED] transition-colors ${
                      isCurrent
                        ? "bg-[#05AC5F] text-white font-bold"
                        : isDone
                        ? "bg-[#E8F5EE] text-[#048A4C] font-semibold cursor-pointer"
                        : "text-[#666666]"
                    }`}
                  >
                    <span className="hidden sm:inline">{item.step}. {item.label}</span>
                    <span className="sm:hidden font-bold">{item.step}</span>
                  </button>
                );
              })}
            </div>

            <form onSubmit={handleSubmit} noValidate className="p-4 sm:p-9 space-y-5 sm:space-y-6">
              {hasErrors && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-xs font-semibold text-rose-700 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{Object.values(formErrors)[0]}</span>
                </div>
              )}

              {/* Step 1: Organization Identity */}
              {step === 1 && (
                <div className="space-y-5">
                  <div>
                    <h2 className="text-xl sm:text-2xl font-bold text-[#0C0C0C]">
                      Organization &amp; Property Details
                    </h2>
                    <p className="text-sm text-[#4B5563] mt-1">
                      Enter the name and address of your hotel, hostel, clinic, or company.
                    </p>
                  </div>

                  <div className="space-y-4">
                    <div>
                      <label htmlFor="b2b-name" className="text-xs font-bold text-[#333333] block mb-1.5">
                        Company / Property Legal Name *
                      </label>
                      <input
                        id="b2b-name"
                        type="text"
                        placeholder="e.g. The Grand Palace Hotel & Suites"
                        value={formData.businessName}
                        onChange={(e) => setFormData({ ...formData, businessName: e.target.value })}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C] bg-white transition-colors"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label htmlFor="b2b-category" className="text-xs font-bold text-[#333333] block mb-1.5">
                          Business Category *
                        </label>
                        <select
                          id="b2b-category"
                          value={formData.category}
                          onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                          className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C] bg-white transition-colors"
                        >
                          {B2B_CATEGORIES.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label htmlFor="b2b-units" className="text-xs font-bold text-[#333333] block mb-1.5">
                          Number of Locations
                        </label>
                        <select
                          id="b2b-units"
                          value={formData.unitsCount}
                          onChange={(e) => setFormData({ ...formData, unitsCount: e.target.value })}
                          className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C] bg-white transition-colors"
                        >
                          <option value="1 Location">Single Location</option>
                          <option value="2 - 5 Locations">2 – 5 Locations</option>
                          <option value="6+ Locations">6+ Locations</option>
                        </select>
                      </div>
                    </div>

                    <div>
                      <label htmlFor="b2b-address" className="text-xs font-bold text-[#333333] block mb-1.5">
                        Property Address *
                      </label>
                      <input
                        id="b2b-address"
                        type="text"
                        placeholder="Street address, building name, landmark"
                        value={formData.address}
                        onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C] bg-white transition-colors"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label htmlFor="b2b-city" className="text-xs font-bold text-[#333333] block mb-1.5">
                          City *
                        </label>
                        <input
                          id="b2b-city"
                          type="text"
                          placeholder="e.g. Kasganj, Aligarh, Agra"
                          value={formData.city}
                          onChange={(e) => setFormData({ ...formData, city: e.target.value })}
                          className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C] bg-white transition-colors"
                        />
                      </div>

                      <div>
                        <label htmlFor="b2b-pincode" className="text-xs font-bold text-[#333333] block mb-1.5">
                          Pincode *
                        </label>
                        <input
                          id="b2b-pincode"
                          type="text"
                          maxLength={6}
                          placeholder="207123"
                          value={formData.pincode}
                          onChange={(e) =>
                            setFormData({ ...formData, pincode: e.target.value.replace(/\D/g, "") })
                          }
                          className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C] bg-white transition-colors"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Step 2: Authorized Contact */}
              {step === 2 && (
                <div className="space-y-5">
                  <div>
                    <h2 className="text-xl sm:text-2xl font-bold text-[#0C0C0C]">
                      Primary Contact Person
                    </h2>
                    <p className="text-sm text-[#4B5563] mt-1">
                      Our B2B coordinator will contact this person to schedule pickups and billing.
                    </p>
                  </div>

                  <div className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label htmlFor="b2b-contact-name" className="text-xs font-bold text-[#333333] block mb-1.5">
                          Full Name *
                        </label>
                        <input
                          id="b2b-contact-name"
                          type="text"
                          placeholder="e.g. Rajesh Sharma"
                          value={formData.contactName}
                          onChange={(e) => setFormData({ ...formData, contactName: e.target.value })}
                          className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C] bg-white transition-colors"
                        />
                      </div>

                      <div>
                        <label htmlFor="b2b-role" className="text-xs font-bold text-[#333333] block mb-1.5">
                          Role / Designation *
                        </label>
                        <select
                          id="b2b-role"
                          value={formData.designation}
                          onChange={(e) => setFormData({ ...formData, designation: e.target.value })}
                          className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C] bg-white transition-colors"
                        >
                          <option value="General Manager">General Manager (GM)</option>
                          <option value="Procurement Head">Procurement / Purchase Head</option>
                          <option value="Executive Housekeeper">Executive Housekeeper</option>
                          <option value="Operations Director">Operations / Admin Head</option>
                          <option value="Proprietor / Owner">Proprietor / Owner</option>
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label htmlFor="b2b-phone" className="text-xs font-bold text-[#333333] block mb-1.5">
                          Mobile Number *
                        </label>
                        <div className="flex">
                          <span className="inline-flex items-center px-3 rounded-l-xl border border-r-0 border-[#DDE5ED] bg-[#F9FAFC] text-xs font-bold text-[#333333]">
                            +91
                          </span>
                          <input
                            id="b2b-phone"
                            type="tel"
                            maxLength={10}
                            placeholder="9876543210"
                            value={formData.phone}
                            onChange={(e) =>
                              setFormData({ ...formData, phone: e.target.value.replace(/\D/g, "") })
                            }
                            className="w-full px-3.5 py-2.5 rounded-r-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C] bg-white transition-colors"
                          />
                        </div>
                      </div>

                      <div>
                        <label htmlFor="b2b-wa" className="text-xs font-bold text-[#333333] block mb-1.5">
                          WhatsApp Number (Optional)
                        </label>
                        <div className="flex">
                          <span className="inline-flex items-center px-3 rounded-l-xl border border-r-0 border-[#DDE5ED] bg-[#F9FAFC] text-xs font-bold text-[#333333]">
                            +91
                          </span>
                          <input
                            id="b2b-wa"
                            type="tel"
                            maxLength={10}
                            placeholder="Same or alternate"
                            value={formData.whatsapp}
                            onChange={(e) =>
                              setFormData({ ...formData, whatsapp: e.target.value.replace(/\D/g, "") })
                            }
                            className="w-full px-3.5 py-2.5 rounded-r-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C] bg-white transition-colors"
                          />
                        </div>
                      </div>
                    </div>

                    <div>
                      <label htmlFor="b2b-email" className="text-xs font-bold text-[#333333] block mb-1.5">
                        Work Email (For Invoices &amp; Contract) *
                      </label>
                      <input
                        id="b2b-email"
                        type="email"
                        placeholder="manager@hotel.com"
                        value={formData.email}
                        onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C] bg-white transition-colors"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Step 3: Bulk Volume & Services */}
              {step === 3 && (
                <div className="space-y-5">
                  <div>
                    <h2 className="text-xl sm:text-2xl font-bold text-[#0C0C0C]">
                      Bulk Order Volume &amp; Services
                    </h2>
                    <p className="text-sm text-[#4B5563] mt-1">
                      Tell us your daily load, pickup frequency, and garment care needs.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label htmlFor="b2b-vol" className="text-xs font-bold text-[#333333] block mb-1.5">
                        Estimated Daily Load
                      </label>
                      <select
                        id="b2b-vol"
                        value={formData.dailyVolume}
                        onChange={(e) => setFormData({ ...formData, dailyVolume: e.target.value })}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C] bg-white transition-colors"
                      >
                        <option value="50 - 150 kg / day">50 – 150 kg / day</option>
                        <option value="150 - 500 kg / day">150 – 500 kg / day</option>
                        <option value="500 - 1,500+ kg / day">500 – 1,500+ kg / day</option>
                        <option value="Custom Piece Count">Custom Piece Count</option>
                      </select>
                    </div>

                    <div>
                      <label htmlFor="b2b-freq" className="text-xs font-bold text-[#333333] block mb-1.5">
                        Pickup Frequency
                      </label>
                      <select
                        id="b2b-freq"
                        value={formData.frequency}
                        onChange={(e) => setFormData({ ...formData, frequency: e.target.value })}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C] bg-white transition-colors"
                      >
                        <option value="Daily 2x (Morning & Evening)">Daily 2x (Morning &amp; Evening)</option>
                        <option value="Daily 1x (Standard)">Daily 1x (Fixed Time)</option>
                        <option value="Alternate Days (Mon-Wed-Fri)">Alternate Days (Mon-Wed-Fri)</option>
                        <option value="On-Demand Bulk Dispatch">On-Demand Bulk Dispatch</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-bold text-[#333333] block mb-2">
                      Select Required Care Services *
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {CARE_SERVICES.map((svc) => {
                        const isSelected = formData.services.includes(svc);
                        return (
                          <button
                            type="button"
                            key={svc}
                            onClick={() => handleServiceToggle(svc)}
                            className={`p-3 rounded-xl border text-left text-xs font-semibold flex items-center gap-3 transition-colors cursor-pointer ${
                              isSelected
                                ? "border-[#05AC5F] bg-[#F4FBF7] text-[#0C0C0C]"
                                : "border-[#DDE5ED] bg-[#F9FAFC] text-[#4B5563] hover:border-[#05AC5F]"
                            }`}
                          >
                            <span
                              className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                                isSelected
                                  ? "border-[#05AC5F] bg-[#05AC5F] text-white"
                                  : "border-[#DDE5ED] bg-white"
                              }`}
                            >
                              {isSelected && <Check className="w-3 h-3" />}
                            </span>
                            <span>{svc}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-bold text-[#333333] block mb-2">
                      Preferred Turnaround Window
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {["24 Hours Express Turnaround", "48 Hours Standard Processing"].map((slaOption) => (
                        <button
                          type="button"
                          key={slaOption}
                          onClick={() => setFormData({ ...formData, sla: slaOption })}
                          className={`p-3 rounded-xl border text-xs font-bold text-center cursor-pointer transition-colors ${
                            formData.sla === slaOption
                              ? "border-[#05AC5F] bg-[#E8F5EE] text-[#048A4C]"
                              : "border-[#DDE5ED] bg-[#F9FAFC] text-[#4B5563] hover:border-[#05AC5F]"
                          }`}
                        >
                          {slaOption}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* Step 4: Billing & Tax Details */}
              {step === 4 && (
                <div className="space-y-5">
                  <div>
                    <h2 className="text-xl sm:text-2xl font-bold text-[#0C0C0C]">
                      Billing Terms &amp; GST Details
                    </h2>
                    <p className="text-sm text-[#4B5563] mt-1">
                      Formal GST tax invoices with SAC 9997 codes for Input Tax Credit (ITC).
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label htmlFor="b2b-gstin" className="text-xs font-bold text-[#333333] block mb-1.5">
                        Company GSTIN (Optional)
                      </label>
                      <input
                        id="b2b-gstin"
                        type="text"
                        maxLength={15}
                        placeholder="09ABCDE1234F1Z5"
                        value={formData.gstin || ""}
                        onChange={(e) =>
                          setFormData({ ...formData, gstin: e.target.value.toUpperCase() })
                        }
                        className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C] bg-white uppercase transition-colors"
                      />
                    </div>

                    <div>
                      <label htmlFor="b2b-pan" className="text-xs font-bold text-[#333333] block mb-1.5">
                        Company PAN (Optional)
                      </label>
                      <input
                        id="b2b-pan"
                        type="text"
                        maxLength={10}
                        placeholder="ABCDE1234F"
                        value={formData.pan || ""}
                        onChange={(e) =>
                          setFormData({ ...formData, pan: e.target.value.toUpperCase() })
                        }
                        className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C] bg-white uppercase transition-colors"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label htmlFor="b2b-billing" className="text-xs font-bold text-[#333333] block mb-1.5">
                        Billing Model
                      </label>
                      <select
                        id="b2b-billing"
                        value={formData.billingModel}
                        onChange={(e) => setFormData({ ...formData, billingModel: e.target.value })}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C] bg-white transition-colors"
                      >
                        <option value="Per Kg Weight Basis">Per Kg Weight Basis</option>
                        <option value="Per Piece Itemized Rate">Per Piece Itemized Rate</option>
                        <option value="Monthly Retainer Contract">Monthly Retainer Contract</option>
                      </select>
                    </div>

                    <div>
                      <label htmlFor="b2b-credit" className="text-xs font-bold text-[#333333] block mb-1.5">
                        Invoice Cycle
                      </label>
                      <select
                        id="b2b-credit"
                        value={formData.creditTerms}
                        onChange={(e) => setFormData({ ...formData, creditTerms: e.target.value })}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C] bg-white transition-colors"
                      >
                        <option value="Weekly Invoicing">Weekly Invoicing</option>
                        <option value="Net 15 Days Credit">Net 15 Days Credit</option>
                        <option value="Net 30 Days Monthly Invoicing">Net 30 Days Monthly</option>
                        <option value="Advance Pre-Funded Wallet">Advance Corporate Wallet</option>
                      </select>
                    </div>
                  </div>
                </div>
              )}

              {/* Step 5: Sample Trial & Review */}
              {step === 5 && (
                <div className="space-y-5">
                  <div>
                    <h2 className="text-xl sm:text-2xl font-bold text-[#0C0C0C]">
                      Sample Trial Wash &amp; Review
                    </h2>
                    <p className="text-sm text-[#4B5563] mt-1">
                      Try our 25–50 kg sample lot before finalizing your regular schedule.
                    </p>
                  </div>

                  <label className="rounded-2xl bg-[#F4FBF7] border border-[#BDE2CE] p-4 flex items-start justify-between gap-4 cursor-pointer">
                    <div>
                      <div className="text-sm font-bold text-[#0C0C0C]">
                        Request Free 25–50 kg Sample Test Wash
                      </div>
                      <p className="text-xs text-[#333333] mt-1 leading-relaxed">
                        We will pick up a 25–50 kg test batch, process it with steam pressing, and return it within 24 hours at zero cost.
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={formData.trialRequested}
                      onChange={(e) => setFormData({ ...formData, trialRequested: e.target.checked })}
                      className="w-5 h-5 rounded border-[#DDE5ED] accent-[#05AC5F] mt-0.5 shrink-0"
                    />
                  </label>

                  {formData.trialRequested && (
                    <div>
                      <label htmlFor="b2b-trial-date" className="text-xs font-bold text-[#333333] block mb-1.5">
                        Preferred Sample Pickup Date
                      </label>
                      <input
                        id="b2b-trial-date"
                        type="date"
                        value={formData.trialDate || ""}
                        min={new Date().toISOString().slice(0, 10)}
                        onChange={(e) => setFormData({ ...formData, trialDate: e.target.value })}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C] bg-white transition-colors"
                      />
                    </div>
                  )}

                  <div>
                    <label htmlFor="b2b-notes" className="text-xs font-bold text-[#333333] block mb-1.5">
                      Packaging or Handling Notes (Optional)
                    </label>
                    <textarea
                      id="b2b-notes"
                      rows={3}
                      placeholder="e.g. Pack bedsheets in 10-piece bundles, mild fragrance detergent..."
                      value={formData.specialNotes || ""}
                      onChange={(e) => setFormData({ ...formData, specialNotes: e.target.value })}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C] bg-white transition-colors"
                    />
                  </div>

                  {/* Summary Preview */}
                  <div className="rounded-2xl bg-[#F9FAFC] border border-[#DDE5ED] p-4 space-y-2 text-xs">
                    <div className="font-bold text-[#0C0C0C] pb-1.5 border-b border-[#DDE5ED]">
                      Registration Summary
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-[#666666]">Business</span>
                      <span className="font-bold text-[#0C0C0C] text-right">{formData.businessName || "—"}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-[#666666]">Category</span>
                      <span className="font-semibold text-[#0C0C0C] text-right">{formData.category}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-[#666666]">Contact</span>
                      <span className="font-semibold text-[#0C0C0C] text-right">
                        {formData.contactName} ({formData.phone})
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-[#666666]">Daily Load</span>
                      <span className="font-semibold text-[#0C0C0C] text-right">{formData.dailyVolume}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-[#666666]">Schedule</span>
                      <span className="font-semibold text-[#0C0C0C] text-right">{formData.frequency}</span>
                    </div>
                  </div>

                  <label className="flex items-center gap-2.5 cursor-pointer select-none p-3.5 rounded-xl border border-[#DDE5ED] bg-[#F9FAFC] hover:border-[#05AC5F] transition-colors">
                    <input
                      type="checkbox"
                      checked={Boolean(formData.isConsultation)}
                      onChange={(e) => setFormData({ ...formData, isConsultation: e.target.checked })}
                      className="w-4 h-4 rounded border-[#DDE5ED] accent-[#05AC5F]"
                    />
                    <span className="text-xs font-semibold text-[#0C0C0C]">
                      Request a B2B consultation &amp; custom volume rate card review
                    </span>
                  </label>

                  <FormConsentCheckbox
                    id="b2b-consent"
                    checked={hasConsent}
                    onChange={setHasConsent}
                    hasError={Boolean(formErrors.consent && !hasConsent)}
                    label="I confirm I am authorized to register this business, agree to QuickPress Commercial SLA, Terms & Privacy Policy, and give consent to be contacted."
                  />
                </div>
              )}

              {/* Navigation Buttons */}
              <div className="flex items-center justify-between pt-5 border-t border-[#DDE5ED]">
                {step > 1 ? (
                  <button
                    type="button"
                    onClick={handleBack}
                    className="inline-flex items-center gap-2 px-5 py-3 rounded-xl border border-[#DDE5ED] hover:border-[#05AC5F] text-xs font-bold text-[#0C0C0C] cursor-pointer transition-colors"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    <span>Back</span>
                  </button>
                ) : (
                  <div />
                )}

                {step < 5 ? (
                  <button
                    type="button"
                    onClick={handleNext}
                    className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] text-white text-xs font-bold cursor-pointer transition-colors"
                  >
                    <span>Continue</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="inline-flex items-center gap-2 px-7 py-3.5 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] disabled:opacity-60 text-white text-xs font-bold cursor-pointer transition-colors"
                  >
                    <Check className="w-4 h-4" />
                    <span>{isSubmitting ? "Submitting..." : "Complete Registration"}</span>
                  </button>
                )}
              </div>
            </form>
          </div>
        ) : (
          /* Clean Registration Confirmation Card */
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            className="rounded-3xl bg-white border border-[#BDE2CE] shadow-xs overflow-hidden text-left"
          >
            <div className="bg-[#E8F5EE] p-7 sm:p-9 text-center border-b border-[#BFE3CE] space-y-2">
              <div className="w-12 h-12 rounded-2xl bg-[#05AC5F] text-white flex items-center justify-center mx-auto mb-3">
                <Check className="w-6 h-6" />
              </div>
              <h2 className="text-2xl sm:text-3xl font-bold text-[#0C0C0C]">
                B2B Bulk Order Registration Logged
              </h2>
              <p className="text-sm text-[#333333] max-w-lg mx-auto">
                Your enterprise request is saved in the QuickPress B2B desk. An operations coordinator will reach out shortly.
              </p>
            </div>

            <div className="p-6 sm:p-9 space-y-6">
              <div className="rounded-2xl border border-dashed border-[#05AC5F] bg-[#F4FBF7] p-6 text-center space-y-3">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#048A4C] block">
                  UNIQUE B2B CLIENT REFERENCE
                </span>
                <div className="flex items-center justify-center gap-3 flex-wrap">
                  <span className="text-2xl sm:text-4xl font-bold text-[#0C0C0C] tabular-nums">
                    {registeredB2BId}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyId}
                    className="px-3 py-2 rounded-xl bg-white border border-[#DDE5ED] hover:border-[#05AC5F] text-xs font-bold text-[#0C0C0C] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    {copied ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#05AC5F]" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy ID</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div className="rounded-2xl border border-[#DDE5ED] bg-[#F9FAFC] p-4 space-y-2">
                  <div className="font-bold text-[#0C0C0C] pb-1.5 border-b border-[#DDE5ED]">
                    Business Record
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[#666666]">Organization</span>
                    <span className="font-bold text-[#0C0C0C] text-right">{formData.businessName}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[#666666]">Category</span>
                    <span className="text-[#0C0C0C] text-right">{formData.category}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[#666666]">City / Pincode</span>
                    <span className="text-[#0C0C0C] text-right">
                      {formData.city} • {formData.pincode}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[#666666]">Daily Volume</span>
                    <span className="font-bold text-[#0C0C0C] text-right">{formData.dailyVolume}</span>
                  </div>
                </div>

                <div className="rounded-2xl border border-[#DDE5ED] bg-[#F9FAFC] p-4 space-y-2">
                  <div className="font-bold text-[#0C0C0C] pb-1.5 border-b border-[#DDE5ED]">
                    Assigned Operations Desk
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[#666666]">Team</span>
                    <span className="font-bold text-[#0C0C0C] text-right">QuickPress B2B Desk</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[#666666]">Email</span>
                    <span className="text-[#048A4C] font-semibold text-right">official.quickpress@gmail.com</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[#666666]">Sample Wash</span>
                    <span className="font-bold text-[#0C0C0C] text-right">
                      {formData.trialRequested ? `Scheduled: ${formData.trialDate}` : "Standard Contract"}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-3 pt-3 border-t border-[#DDE5ED]">
                <button
                  type="button"
                  onClick={handleDialB2B}
                  disabled={isDialing}
                  className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] text-white text-xs font-bold transition-colors cursor-pointer"
                >
                  <Phone className="w-4 h-4" />
                  <span>{isDialing ? "Connecting..." : "Call B2B Desk"}</span>
                </button>

                <button
                  type="button"
                  onClick={handleOpenWhatsAppB2B}
                  className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-white border border-[#DDE5ED] hover:border-[#05AC5F] text-xs font-bold text-[#0C0C0C] transition-colors cursor-pointer"
                >
                  <MessageCircle className="w-4 h-4 text-[#05AC5F]" />
                  <span>WhatsApp Coordination</span>
                </button>

                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-[#F9FAFC] border border-[#DDE5ED] hover:border-[#05AC5F] text-xs font-bold text-[#0C0C0C] transition-colors cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>Print Record</span>
                </button>
              </div>

              <div className="text-center pt-1">
                <button
                  type="button"
                  onClick={handleReset}
                  className="text-xs font-semibold text-[#666666] hover:text-[#0C0C0C] underline cursor-pointer"
                >
                  Register Another Business or Branch
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </section>
    </div>
  );
}

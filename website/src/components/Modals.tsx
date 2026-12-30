import React, { useState, useEffect } from "react";
import { Store, Bike, Check, Copy, CheckCircle2, AlertCircle } from "lucide-react";
import { apiUrl } from "@/utils/api";
import { sanitizeWebsiteError } from "@/utils/error-sanitizer";
import { trackEvent } from "@/utils/analytics";
import { ServiceInfo, JobPosition } from "@/types";
import { IconClose, IconCheck, IconApple, IconGooglePlay } from "./Icons";
import { FormConsentCheckbox } from "./FormConsentCheckbox";
import {
  triggerInstantAppLaunch,
  isAndroidDevice,
  CUSTOMER_WEB_APP_URL,
  APK_CUSTOMER_DOWNLOAD_URL,
  PLAY_STORE_CUSTOMER_URL,
  APP_STORE_CUSTOMER_URL,
} from "@/utils/mobileAppRedirect";

const GREEN = "#1A7A3C";
const YELLOW = "#F59E0B";

const SERVICES_DATA: ServiceInfo[] = [
  {
    id: "laundry",
    title: "Laundry & Dry Cleaning",
    category: "Garment Care",
    tagline: "Fresh, neatly folded garments returned within 24 hours.",
    desc: "Pickup, professional eco-wash, crisp pressing, and doorstep return. From everyday wear to delicate formal garments.",
    price: "From ₹49 / kg",
    turnaround: "24-48 Hours",
    features: [
      "Wash, tumble dry & crisp folding",
      "Eco-friendly hypo-allergenic detergents",
      "Delicate garment & formal dry cleaning",
      "Custom folding & hanging preferences",
      "Doorstep pickup & scheduled return slots",
    ],
    accentColor: GREEN,
    bgLight: "#E8F7EE",
  },
  {
    id: "bag-leather",
    title: "Bag & Leather Cleaning",
    category: "Specialized Fabric & Leather",
    tagline: "Professional deep restoration for luxury handbags, jackets & suede.",
    desc: "Conditioning, stain extraction, deodorization, zipper care, and moisture-seal finish for leather jackets and luxury designer bags.",
    price: "From ₹299 / piece",
    turnaround: "48-72 Hours",
    features: [
      "Pure leather & suede deep stain extraction",
      "Wax buffing & color tone rejuvenation",
      "Handbag interior lining deep sanitization",
      "Hardware polish & zipper conditioning",
      "Moisture-seal & anti-fungal barrier coating",
    ],
    accentColor: "#92400E",
    bgLight: "#FEF3C7",
  },
  {
    id: "business",
    title: "Business Services",
    category: "Enterprise Fleet",
    tagline: "Dedicated operational logistics for modern enterprises.",
    desc: "Technology, scheduled route logistics, and volume fulfillment support designed to help retail and corporate businesses scale faster.",
    price: "Custom SLA",
    turnaround: "Scheduled & On-Demand",
    features: [
      "Bulk scheduled daily & weekly pickups",
      "Automated API integration & dispatch webhook",
      "Dedicated account manager & guaranteed SLA",
      "Multi-location corporate billing dashboard",
      "Consolidated monthly invoicing",
    ],
    accentColor: "#7C3AED",
    bgLight: "#F5F3FF",
  },
  {
    id: "local",
    title: "Local Services",
    category: "Neighborhood Hub",
    tagline: "A curated ecosystem of verified local everyday specialists.",
    desc: "Connecting vetted local service partners—from tailoring and repairs to specialty care—directly to your home with transparent rates.",
    price: "Transparent Rates",
    turnaround: "Same-Day Booking",
    features: [
      "100% background-verified local artisans",
      "Upfront pricing with zero hidden surcharges",
      "Guaranteed satisfaction or free rework",
      "Direct in-app messaging with technicians",
      "Contactless payment & digital invoicing",
    ],
    accentColor: "#D97706",
    bgLight: "#FFFBEB",
  },
];

// ─── Booking Modal ───────────────────────────────────────────────────────────
export function BookingModal({
  isOpen,
  onClose,
  initialServiceId,
  onShowToast,
}: {
  isOpen: boolean;
  onClose: () => void;
  initialServiceId?: string;
  onShowToast: (msg: string) => void;
}) {
  const [selectedService, setSelectedService] = useState(initialServiceId || "laundry");
  const [address, setAddress] = useState("");
  const [date, setDate] = useState("Today, Immediate Window (Under 45m)");
  const [notes, setNotes] = useState("");
  const [isConsultation, setIsConsultation] = useState(false);
  const [isSubmitted, setIsSubmitted] = useState(false);

  useEffect(() => {
    if (initialServiceId) {
      setSelectedService(initialServiceId);
    }
  }, [initialServiceId]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitted(true);
    onShowToast("Booking confirmed! Order #QP-94820 is scheduled.");
  };

  const handleResetAndClose = () => {
    setIsSubmitted(false);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60 animate-fade-in">
      <div className="bg-white rounded-t-3xl sm:rounded-3xl max-w-lg w-full p-5 sm:p-8 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-8 shadow-2xl border border-gray-100 relative animate-slide-up max-h-[92dvh] overflow-y-auto">
        <button
          onClick={handleResetAndClose}
          aria-label="Close modal"
          className="absolute top-4 right-4 w-10 h-10 flex items-center justify-center rounded-full text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors cursor-pointer"
        >
          <IconClose className="w-5 h-5" />
        </button>

        {!isSubmitted ? (
          <div>
            <h3 className="text-2xl font-black text-gray-900 mb-1">Schedule a Service</h3>
            <p className="text-xs sm:text-sm text-gray-500 mb-6">
              Select your service and pickup window for instant courier dispatch.
            </p>

            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Service selector */}
              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase mb-2">
                  1. Choose Service
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {SERVICES_DATA.map((s) => (
                    <button
                      type="button"
                      key={s.id}
                      onClick={() => setSelectedService(s.id)}
                      className={`p-3 rounded-xl border-2 text-left text-xs font-bold transition-all cursor-pointer ${selectedService === s.id
                          ? "border-black bg-zinc-100 text-black ring-2 ring-black/10"
                          : "border-zinc-200 text-gray-700 hover:border-black hover:bg-zinc-50"
                        }`}
                    >
                      <div>{s.title}</div>
                      <span className="text-[10px] font-normal text-gray-500">{s.price}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Address input */}
              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase mb-1">
                  2. Pickup Address
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Flat/House No, Building, Landmark, Area"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl border border-gray-300 text-sm focus:outline-none focus:border-black"
                />
              </div>

              {/* Time slot */}
              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase mb-1">
                  3. Pickup Window
                </label>
                <select
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl border border-gray-300 text-sm focus:outline-none focus:border-black bg-white"
                >
                  <option>Today, Immediate Window (Under 45m)</option>
                  <option>Today, Afternoon (2:00 PM – 4:00 PM)</option>
                  <option>Today, Evening (6:00 PM – 8:00 PM)</option>
                  <option>Tomorrow Morning (9:00 AM – 11:00 AM)</option>
                  <option>Tomorrow Afternoon (1:00 PM – 3:00 PM)</option>
                </select>
              </div>

              {/* Special notes */}
              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase mb-1">
                  4. Special Instructions (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. Leave with doorman, delicate garment"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl border border-gray-300 text-sm focus:outline-none focus:border-black"
                />
              </div>

              {/* Consultation / Fabric Care Expert Checkbox */}
              <label className="flex items-center gap-2.5 cursor-pointer select-none p-3 rounded-xl border border-zinc-200 hover:border-black bg-zinc-50 transition-all">
                <input
                  type="checkbox"
                  checked={isConsultation}
                  onChange={(e) => setIsConsultation(e.target.checked)}
                  className="size-4 rounded text-emerald-600 focus:ring-emerald-500 border-zinc-400 accent-[#1A7A3C]"
                />
                <span className="text-xs font-bold text-slate-900">
                  Free Garment Care &amp; Fabric Consultation
                </span>
              </label>

              {/* Total & Submit */}
              <div className="pt-3 border-t border-gray-100 flex items-center justify-between">
                <div>
                  <span className="text-[10px] uppercase font-bold text-gray-400 block">
                    Estimated Total
                  </span>
                  <span className="text-base font-black text-gray-900">
                    ₹249 (Pay on Delivery)
                  </span>
                </div>

                <button
                  type="submit"
                  className="px-6 py-3 rounded-full font-black text-black text-sm shadow-lg hover:scale-105 transition-all cursor-pointer bg-[#22c55e] hover:bg-[#16a34a]"
                >
                  Confirm Booking →
                </button>
              </div>

              <p className="text-[11px] text-gray-500 text-center mt-3 leading-relaxed">
                By creating an account, you acknowledge that you have read and understood our{" "}
                <a href="#privacy" onClick={onClose} className="text-black font-bold underline">
                  Privacy Policy
                </a>{" "}
                and agree to the applicable{" "}
                <a href="#terms" onClick={onClose} className="text-black font-bold underline">
                  Terms & Conditions
                </a>.
              </p>
            </form>
          </div>
        ) : (
          <div className="text-center py-6">
            <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-800 flex items-center justify-center mx-auto mb-4 text-2xl font-bold">
              ✓
            </div>
            <h3 className="text-2xl font-black text-gray-900 mb-2">Order Confirmed!</h3>
            <p className="text-sm text-gray-600 mb-6">
              Your request for <strong>{SERVICES_DATA.find((s) => s.id === selectedService)?.title}</strong> has been received. Driver is assigned.
            </p>
            <div className="p-4 bg-gray-50 rounded-2xl border border-gray-200 text-left text-xs space-y-2 mb-6">
              <div className="flex justify-between">
                <span className="text-gray-500">Order ID:</span>
                <span className="font-bold text-gray-900">#QP-94820</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Pickup Address:</span>
                <span className="font-bold text-gray-900 truncate max-w-[200px]">{address || "Doorstep Address"}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Scheduled Slot:</span>
                <span className="font-bold text-gray-900">{date}</span>
              </div>
            </div>
            <button
              onClick={handleResetAndClose}
              className="px-8 py-3 rounded-full font-bold text-white text-sm cursor-pointer shadow-md"
              style={{ background: GREEN }}
            >
              Done & Return
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

const PARTNER_SERVICE_OPTIONS = [
  "Wash & Fold",
  "Steam Iron",
  "Dry Cleaning",
  "Shoe & Bag Care",
  "Blankets & Curtains",
];

// ─── Partner & Delivery Rider Onboarding Modal ─────────────────────────────────
export function PartnerModal({
  isOpen,
  onClose,
  onShowToast,
}: {
  isOpen: boolean;
  onClose: () => void;
  onShowToast: (msg: string) => void;
}) {
  const [roleType, setRoleType] = useState<"partner" | "rider">("partner");

  // Shared location & contact fields
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [email, setEmail] = useState("");
  const [city, setCity] = useState("Kasganj");
  const [pincode, setPincode] = useState("");
  const [addressOrLocality, setAddressOrLocality] = useState("");

  // Partner Store specific fields
  const [businessName, setBusinessName] = useState("");
  const [shopCategory, setShopCategory] = useState("Laundromat & Wash Store");
  const [dailyCapacity, setDailyCapacity] = useState("30 - 80 orders / day");
  const [gstStatus, setGstStatus] = useState("Unregistered (< Rs 20L)");
  const [gstOrPan, setGstOrPan] = useState("");
  const [offeredServices, setOfferedServices] = useState<string[]>([
    "Wash & Fold",
    "Steam Iron",
  ]);
  const [openHours, setOpenHours] = useState("7:00 AM - 10:00 PM");

  // Delivery Captain (Rider) specific fields
  const [vehicleType, setVehicleType] = useState("Bike / Motorcycle");
  const [vehicleNumber, setVehicleNumber] = useState("");
  const [hasValidLicense, setHasValidLicense] = useState(true);
  const [upiReady, setUpiReady] = useState(true);
  const [preferredShift, setPreferredShift] = useState("Full Day (7 AM - 9 PM)");

  const [isConsultation, setIsConsultation] = useState(true);
  const [hasConsent, setHasConsent] = useState(false);
  const [formError, setFormError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [ticketId, setTicketId] = useState("");
  const [copiedId, setCopiedId] = useState(false);

  if (!isOpen) return null;

  const toggleService = (svc: string) => {
    setOfferedServices((prev) =>
      prev.includes(svc) ? prev.filter((item) => item !== svc) : [...prev, svc]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");

    const cleanPhone = phone.replace(/\D/g, "");
    const cleanPincode = pincode.replace(/\D/g, "");

    if (!fullName.trim()) {
      setFormError(
        roleType === "partner"
          ? "Please enter the shop owner / proprietor name."
          : "Please enter your full name."
      );
      return;
    }
    if (roleType === "partner" && !businessName.trim()) {
      setFormError("Please enter your laundry store or business name.");
      return;
    }
    if (cleanPhone.length !== 10) {
      setFormError("Please enter a valid 10-digit mobile number.");
      return;
    }
    if (!city.trim() || cleanPincode.length !== 6 || !addressOrLocality.trim()) {
      setFormError("Please enter your city, area/address, and a valid 6-digit pincode.");
      return;
    }
    if (roleType === "partner" && offeredServices.length === 0) {
      setFormError("Please select at least one service your shop offers.");
      return;
    }
    if (!hasConsent) {
      setFormError("Please tick the consent checkbox before submitting your application.");
      return;
    }

    setIsSubmitting(true);

    const structuredDetails =
      roleType === "partner"
        ? [
            `Role: Laundry Partner Store`,
            `Owner: ${fullName.trim()}`,
            `Store Name: ${businessName.trim()}`,
            `Category: ${shopCategory}`,
            `Services: ${offeredServices.join(", ")}`,
            `Daily Capacity: ${dailyCapacity}`,
            `GST Status: ${gstStatus}${gstOrPan.trim() ? ` (${gstOrPan.trim().toUpperCase()})` : ""}`,
            `Hours: ${openHours}`,
            `Address: ${addressOrLocality.trim()}, ${city.trim()} - ${cleanPincode}`,
            whatsapp.trim() ? `WhatsApp: ${whatsapp.trim()}` : "",
          ]
            .filter(Boolean)
            .join(" | ")
        : [
            `Role: Delivery Captain (Rider - 0% Commission)`,
            `Rider Name: ${fullName.trim()}`,
            `Vehicle: ${vehicleType}${vehicleNumber.trim() ? ` (${vehicleNumber.trim().toUpperCase()})` : ""}`,
            `Valid Driving License: ${hasValidLicense ? "Yes" : "No"}`,
            `Smartphone & UPI/Bank Ready: ${upiReady ? "Yes" : "No"}`,
            `Shift: ${preferredShift}`,
            `Locality: ${addressOrLocality.trim()}, ${city.trim()} - ${cleanPincode}`,
            whatsapp.trim() ? `WhatsApp: ${whatsapp.trim()}` : "",
          ]
            .filter(Boolean)
            .join(" | ");

    const payload = {
      fullName:
        roleType === "partner"
          ? `${businessName.trim()} (${fullName.trim()})`
          : fullName.trim(),
      phone: cleanPhone,
      email: email.trim(),
      inquiryType: roleType === "partner" ? "partner" : "rider_onboarding",
      city: `${city.trim()} - ${cleanPincode}`,
      details: structuredDetails,
      message: structuredDetails,
      isConsultation,
      consentAccepted: true,
      sourcePage: "partner_rider_modal",
    };

    try {
      const res = await fetch(apiUrl("/api/public/contact-inquiries"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.detail || "Unable to submit request right now.");
      }

      setTicketId(data?.inquiryId || data?.id || "SUBMITTED");
      setIsSubmitted(true);
      trackEvent("generate_lead", {
        lead_type: roleType === "partner" ? "partner_modal" : "rider_modal",
        category: roleType === "partner" ? shopCategory : vehicleType,
        city: city || "unspecified",
      });
      onShowToast(
        roleType === "partner"
          ? "Partner shop onboarding request submitted!"
          : "Captain rider onboarding request submitted!"
      );
    } catch (err) {
      setFormError(
        sanitizeWebsiteError(err, "Unable to submit request right now. Please retry in a moment.")
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCopyTicket = () => {
    if (!ticketId) return;
    navigator.clipboard
      ?.writeText(ticketId)
      .then(() => {
        setCopiedId(true);
        setTimeout(() => setCopiedId(false), 2000);
      })
      .catch(() => {});
  };

  const handleResetAndClose = () => {
    setIsSubmitted(false);
    setFormError("");
    setTicketId("");
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/55">
      <div className="bg-white rounded-t-3xl sm:rounded-3xl max-w-2xl w-full p-5 sm:p-8 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-8 shadow-xl border border-[#DDE5ED] relative max-h-[92dvh] overflow-y-auto text-left">
        <button
          type="button"
          onClick={handleResetAndClose}
          aria-label="Close onboarding form"
          className="absolute top-4 right-4 w-10 h-10 flex items-center justify-center rounded-full text-[#4B5563] hover:text-[#0C0C0C] hover:bg-[#F4F7F9] transition-colors cursor-pointer"
        >
          <IconClose className="w-5 h-5" />
        </button>

        {!isSubmitted ? (
          <div className="space-y-5">
            <div>
              <span className="text-[11px] font-bold tracking-[0.18em] uppercase text-[#048A4C] block">
                QUICKPRESS ONBOARDING
              </span>
              <h3 className="text-2xl font-bold text-[#0C0C0C] mt-1">
                Join QuickPress as a Partner or Rider
              </h3>
              <p className="text-xs sm:text-sm text-[#4B5563] mt-1">
                Register your local laundry shop for daily orders, or join as a 0%-commission Delivery Captain.
              </p>
            </div>

            {/* Role Switcher Tabs */}
            <div className="grid grid-cols-2 gap-2 p-1.5 rounded-2xl bg-[#F4F7F9] border border-[#DDE5ED]">
              <button
                type="button"
                onClick={() => {
                  setRoleType("partner");
                  setFormError("");
                }}
                className={`py-2.5 px-3 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                  roleType === "partner"
                    ? "bg-[#05AC5F] text-white"
                    : "text-[#333333] hover:text-[#0C0C0C]"
                }`}
              >
                <Store className="w-4 h-4" />
                <span>Laundry Partner Shop</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setRoleType("rider");
                  setFormError("");
                }}
                className={`py-2.5 px-3 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                  roleType === "rider"
                    ? "bg-[#05AC5F] text-white"
                    : "text-[#333333] hover:text-[#0C0C0C]"
                }`}
              >
                <Bike className="w-4 h-4" />
                <span>Delivery Captain (Rider)</span>
              </button>
            </div>

            {formError && (
              <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-xs font-semibold text-rose-700 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} noValidate className="space-y-4">
              {roleType === "partner" ? (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label className="block text-xs font-bold text-[#333333] mb-1">
                        Owner / Proprietor Name *
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. Suresh Gupta"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-[#333333] mb-1">
                        Laundry Shop / Business Name *
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. CleanCare Laundry Hub"
                        value={businessName}
                        onChange={(e) => setBusinessName(e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C]"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label className="block text-xs font-bold text-[#333333] mb-1">
                        Shop Type *
                      </label>
                      <select
                        value={shopCategory}
                        onChange={(e) => setShopCategory(e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C] bg-white"
                      >
                        <option>Laundromat &amp; Wash Store</option>
                        <option>Dry Cleaner &amp; Steam Iron</option>
                        <option>Shoe Spa &amp; Bag Care</option>
                        <option>Multi-Service Laundry Hub</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-[#333333] mb-1">
                        Daily Capacity
                      </label>
                      <select
                        value={dailyCapacity}
                        onChange={(e) => setDailyCapacity(e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C] bg-white"
                      >
                        <option>Up to 30 orders / day</option>
                        <option>30 - 80 orders / day</option>
                        <option>80+ orders / day</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#333333] mb-1.5">
                      Services Your Shop Provides *
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {PARTNER_SERVICE_OPTIONS.map((svc) => {
                        const active = offeredServices.includes(svc);
                        return (
                          <button
                            key={svc}
                            type="button"
                            onClick={() => toggleService(svc)}
                            className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                              active
                                ? "bg-[#E8F5EE] border-[#05AC5F] text-[#048A4C]"
                                : "bg-[#F9FAFC] border-[#DDE5ED] text-[#4B5563]"
                            }`}
                          >
                            {active && <Check className="w-3 h-3" />}
                            <span>{svc}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-[#333333] mb-1">
                        GST Status
                      </label>
                      <select
                        value={gstStatus}
                        onChange={(e) => setGstStatus(e.target.value)}
                        className="w-full px-3 py-2.5 rounded-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-xs text-[#0C0C0C] bg-white"
                      >
                        <option>Unregistered (&lt; Rs 20L)</option>
                        <option>Regular GSTIN</option>
                        <option>Composition Dealer</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-[#333333] mb-1">
                        PAN / GSTIN (Optional)
                      </label>
                      <input
                        type="text"
                        maxLength={15}
                        placeholder="PAN or 15-char GSTIN"
                        value={gstOrPan}
                        onChange={(e) => setGstOrPan(e.target.value.toUpperCase())}
                        className="w-full px-3 py-2.5 rounded-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-xs text-[#0C0C0C] uppercase"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-[#333333] mb-1">
                        Operating Hours
                      </label>
                      <select
                        value={openHours}
                        onChange={(e) => setOpenHours(e.target.value)}
                        className="w-full px-3 py-2.5 rounded-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-xs text-[#0C0C0C] bg-white"
                      >
                        <option>7:00 AM - 10:00 PM</option>
                        <option>8:00 AM - 9:00 PM</option>
                        <option>9:00 AM - 8:00 PM</option>
                      </select>
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label className="block text-xs font-bold text-[#333333] mb-1">
                        Rider Full Name *
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. Rahul Kumar"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-[#333333] mb-1">
                        Vehicle Type *
                      </label>
                      <select
                        value={vehicleType}
                        onChange={(e) => setVehicleType(e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C] bg-white"
                      >
                        <option>Bike / Motorcycle</option>
                        <option>Scooter</option>
                        <option>Electric Two-Wheeler (EV)</option>
                        <option>Mini Van / Three-Wheeler</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label className="block text-xs font-bold text-[#333333] mb-1">
                        Vehicle Number (Optional)
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. UP 87 AB 1234"
                        value={vehicleNumber}
                        onChange={(e) => setVehicleNumber(e.target.value.toUpperCase())}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C] uppercase"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-[#333333] mb-1">
                        Preferred Shift
                      </label>
                      <select
                        value={preferredShift}
                        onChange={(e) => setPreferredShift(e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C] bg-white"
                      >
                        <option>Full Day (7 AM - 9 PM)</option>
                        <option>Morning (7 AM - 2 PM)</option>
                        <option>Evening (2 PM - 10 PM)</option>
                        <option>Weekend / Part-Time</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="flex items-center gap-2.5 p-3 rounded-xl border border-[#DDE5ED] bg-[#F9FAFC] text-xs font-semibold text-[#0C0C0C] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={hasValidLicense}
                        onChange={(e) => setHasValidLicense(e.target.checked)}
                        className="w-4 h-4 accent-[#05AC5F]"
                      />
                      <span>Valid Driving License &amp; RC ready</span>
                    </label>
                    <label className="flex items-center gap-2.5 p-3 rounded-xl border border-[#DDE5ED] bg-[#F9FAFC] text-xs font-semibold text-[#0C0C0C] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={upiReady}
                        onChange={(e) => setUpiReady(e.target.checked)}
                        className="w-4 h-4 accent-[#05AC5F]"
                      />
                      <span>Android smartphone &amp; Bank/UPI ready</span>
                    </label>
                  </div>
                </>
              )}

              {/* Shared Contact & Location Block */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-[#333333] mb-1">
                    Mobile Number *
                  </label>
                  <div className="flex">
                    <span className="inline-flex items-center px-3 rounded-l-xl border border-r-0 border-[#DDE5ED] bg-[#F9FAFC] text-xs font-bold text-[#333333]">
                      +91
                    </span>
                    <input
                      type="tel"
                      required
                      maxLength={10}
                      placeholder="9876543210"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value.replace(/\D/g, ""))}
                      className="w-full px-3.5 py-2.5 rounded-r-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C]"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#333333] mb-1">
                    WhatsApp Number (Optional)
                  </label>
                  <div className="flex">
                    <span className="inline-flex items-center px-3 rounded-l-xl border border-r-0 border-[#DDE5ED] bg-[#F9FAFC] text-xs font-bold text-[#333333]">
                      +91
                    </span>
                    <input
                      type="tel"
                      maxLength={10}
                      placeholder="Same or alternate"
                      value={whatsapp}
                      onChange={(e) => setWhatsapp(e.target.value.replace(/\D/g, ""))}
                      className="w-full px-3.5 py-2.5 rounded-r-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C]"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-[#333333] mb-1">
                    {roleType === "partner" ? "Full Shop Address & Landmark *" : "Preferred Zone / Locality *"}
                  </label>
                  <input
                    type="text"
                    required
                    placeholder={
                      roleType === "partner"
                        ? "e.g. Near Soron Gate Market"
                        : "e.g. Civil Lines / Nadrai Gate"
                    }
                    value={addressOrLocality}
                    onChange={(e) => setAddressOrLocality(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#333333] mb-1">
                    City *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Kasganj"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-[#333333] mb-1">
                    6-Digit Pincode *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={6}
                    placeholder="207123"
                    value={pincode}
                    onChange={(e) => setPincode(e.target.value.replace(/\D/g, ""))}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#333333] mb-1">
                    Email Address {roleType === "partner" ? "(Optional)" : "(Optional)"}
                  </label>
                  <input
                    type="email"
                    placeholder="name@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C]"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2.5 cursor-pointer select-none p-3 rounded-xl border border-[#DDE5ED] bg-[#F9FAFC] hover:border-[#05AC5F] transition-colors">
                <input
                  type="checkbox"
                  checked={isConsultation}
                  onChange={(e) => setIsConsultation(e.target.checked)}
                  className="w-4 h-4 accent-[#05AC5F]"
                />
                <span className="text-xs font-semibold text-[#0C0C0C]">
                  {roleType === "partner"
                    ? "Request a free onboarding visit & shop setup call"
                    : "Request a quick phone call for Captain activation"}
                </span>
              </label>

              <FormConsentCheckbox
                id="partner-rider-consent"
                checked={hasConsent}
                onChange={setHasConsent}
                hasError={Boolean(formError && !hasConsent)}
                label="I agree to QuickPress Terms & Privacy Policy and consent to being contacted for Partner / Captain onboarding."
              />

              <div className="pt-2">
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full py-3.5 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] disabled:opacity-60 text-white font-bold text-sm transition-colors cursor-pointer"
                >
                  {isSubmitting
                    ? "Submitting Application..."
                    : roleType === "partner"
                    ? "Submit Partner Shop Application"
                    : "Submit Rider Captain Application"}
                </button>
              </div>
            </form>
          </div>
        ) : (
          <div className="text-center py-6 space-y-5">
            <div className="w-12 h-12 rounded-2xl bg-[#05AC5F] text-white flex items-center justify-center mx-auto">
              <Check className="w-6 h-6" />
            </div>
            <div className="space-y-1.5">
              <h3 className="text-2xl font-bold text-[#0C0C0C]">Application Received</h3>
              <p className="text-sm text-[#4B5563] max-w-md mx-auto">
                Thank you, <strong>{fullName}</strong>. Our QuickPress city onboarding team will contact{" "}
                <strong>+91 {phone}</strong> within 24 hours.
              </p>
            </div>

            {ticketId && (
              <button
                type="button"
                onClick={handleCopyTicket}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#F9FAFC] border border-[#DDE5ED] hover:border-[#05AC5F] text-sm font-bold text-[#0C0C0C] cursor-pointer transition-colors"
              >
                <span>Reference: {ticketId}</span>
                {copiedId ? (
                  <CheckCircle2 className="w-4 h-4 text-[#05AC5F]" />
                ) : (
                  <Copy className="w-4 h-4 text-[#666666]" />
                )}
              </button>
            )}

            <div>
              <button
                type="button"
                onClick={handleResetAndClose}
                className="px-7 py-3 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] text-white font-bold text-xs cursor-pointer transition-colors"
              >
                Done
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Universal Multi-Purpose Contact Center Modal ────────────────────────────
export function ContactModal({
  isOpen,
  onClose,
  onSuccess,
}: {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: (msg?: string) => void;
}) {
  const [inquiryType, setInquiryType] = useState<
    "partner" | "customer_help" | "captain" | "corporate" | "general"
  >("partner");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [city, setCity] = useState("Kasganj");
  const [pincode, setPincode] = useState("");
  const [details, setDetails] = useState("");
  const [message, setMessage] = useState("");
  const [isConsultation, setIsConsultation] = useState(false);
  const [hasConsent, setHasConsent] = useState(false);
  const [consentError, setConsentError] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [submitted, setSubmitted] = useState(false);

  if (!isOpen) return null;

  const INQUIRY_TYPES = [
    { id: "partner", label: "Partner Store Onboarding", desc: "List your laundry, dry cleaner store or ironing shop" },
    { id: "consultation", label: "Expert Consultation", desc: "Book a 1-on-1 operational consultation call" },
    { id: "captain", label: "Captain / Rider Fleet", desc: "Join as a delivery captain or fleet logistics partner" },
    { id: "customer_help", label: "Customer & Order Help", desc: "Order tracking, pickup rescheduling or fabric care inquiry" },
    { id: "corporate", label: "B2B & Hotel Logistics", desc: "Bulk laundry contracts for hotels, salons & corporate staff" },
    { id: "general", label: "General & Media", desc: "General queries, feedback, or business consultation" },
  ];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasConsent) {
      setConsentError(true);
      return;
    }
    setConsentError(false);
    setSubmitError("");
    try {
      const res = await fetch(apiUrl("/api/public/contact-inquiries"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: name,
          phone,
          email,
          inquiryType,
          city: `${city} ${pincode}`.trim(),
          details,
          message: message || details || `Inquiry for ${inquiryType}`,
          isConsultation: isConsultation || String(inquiryType) === "consultation",
          consentAccepted: true,
          sourcePage: "contact_modal",
        }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => null);
        throw new Error(errData?.detail || "Unable to send inquiry right now.");
      }
      setSubmitted(true);
      trackEvent("generate_lead", {
        lead_type: "contact_modal",
        inquiry_type: inquiryType,
      });
      if (onSuccess) {
        onSuccess(`Thank you ${name}! Your inquiry for ${inquiryType.toUpperCase()} has been submitted.`);
      }
    } catch (err) {
      setSubmitError(
        sanitizeWebsiteError(err, "Unable to submit inquiry right now. Please try again.")
      );
    }
  };

  const handleReset = () => {
    setSubmitted(false);
    setName("");
    setPhone("");
    setEmail("");
    setMessage("");
    setPincode("");
    setDetails("");
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/65 animate-fade-in">
      <div className="bg-white rounded-t-3xl sm:rounded-3xl max-w-2xl w-full p-5 sm:p-9 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-9 shadow-2xl border border-gray-100 relative animate-slide-up max-h-[92dvh] overflow-y-auto">
        <button
          onClick={handleReset}
          aria-label="Close contact modal"
          className="absolute top-4 right-4 w-10 h-10 flex items-center justify-center rounded-full text-gray-400 hover:text-gray-700 hover:bg-gray-100 cursor-pointer transition-colors"
        >
          <IconClose className="w-5 h-5" />
        </button>

        {!submitted ? (
          <div className="space-y-6">
            <div>
              <p className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-1">
                QuickPress Help &amp; Contact Center
              </p>
              <h3 className="text-2xl sm:text-3xl font-black text-gray-950">
                How Can We Help You Today?
              </h3>
              <p className="text-xs sm:text-sm text-gray-500 mt-1 leading-relaxed">
                Select your inquiry category below. Our dedicated specialist team will respond within <strong>2 business hours</strong>.
              </p>
            </div>

            {/* Category Switcher Tabs */}
            <div>
              <label className="block text-[11px] font-black uppercase tracking-wider text-gray-700 mb-2">
                1. Select Inquiry Type
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {INQUIRY_TYPES.map((t) => {
                  const isSelected = inquiryType === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setInquiryType(t.id as any)}
                      className={`p-3 rounded-2xl border text-left transition-all cursor-pointer flex flex-col justify-between ${isSelected
                          ? "bg-zinc-100 text-black border-2 border-black shadow-md ring-2 ring-black/10"
                          : "bg-gray-50 border-gray-200 text-gray-700 hover:bg-gray-100"
                        }`}
                    >
                      <span className={`text-xs font-black block ${isSelected ? "text-black" : "text-gray-900"}`}>
                        {t.label}
                      </span>
                      <span className={`text-[10px] mt-1 leading-tight block ${isSelected ? "text-zinc-600" : "text-gray-500"}`}>
                        {t.desc}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Contact Form */}
            <form onSubmit={handleSubmit} className="space-y-4 pt-1">
              {submitError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700">
                  {submitError}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-gray-700 uppercase mb-1">
                    Your Full Name *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Amit Sharma / Rahul Verma"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full px-4 py-2.5 rounded-xl border border-gray-300 text-sm focus:outline-none focus:border-black bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 uppercase mb-1">
                    Phone / WhatsApp Number (+91) *
                  </label>
                  <input
                    type="tel"
                    required
                    placeholder="+91 98765 43210"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full px-4 py-2.5 rounded-xl border border-gray-300 text-sm focus:outline-none focus:border-black bg-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-gray-700 uppercase mb-1">
                    Email Address *
                  </label>
                  <input
                    type="email"
                    required
                    placeholder="name@gmail.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full px-4 py-2.5 rounded-xl border border-gray-300 text-sm focus:outline-none focus:border-black bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 uppercase mb-1">
                    Operating City / State *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Kasganj / Agra / Aligarh"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="w-full px-4 py-2.5 rounded-xl border border-gray-300 text-sm focus:outline-none focus:border-black bg-white"
                  />
                </div>
              </div>

              {/* Dynamic Field Based on Selected Category */}
              {inquiryType === "partner" && (
                <div className="p-3.5 bg-zinc-50 rounded-2xl border border-zinc-200 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-zinc-950 uppercase mb-1">
                      Business Facility Type
                    </label>
                    <select
                      value={details}
                      onChange={(e) => setDetails(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-zinc-300 text-xs font-bold text-gray-900 bg-white focus:outline-none focus:border-black"
                    >
                      <option value="Laundromat / Wash & Fold Store">Laundromat / Wash & Fold Store</option>
                      <option value="Dry Cleaner & Steam Press Plant">Dry Cleaner & Steam Press Facility</option>
                      <option value="Shoe & Leather Care Spa">Shoe & Leather Care Spa</option>
                      <option value="Independent Logistics Fleet">Independent Logistics Fleet</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-zinc-950 uppercase mb-1">
                      Target Area / Pincode
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Bilram Gate / Pincode 207123"
                      value={pincode}
                      onChange={(e) => setPincode(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-zinc-300 text-xs text-gray-900 bg-white focus:outline-none focus:border-black"
                    />
                  </div>
                </div>
              )}

              {inquiryType === "customer_help" && (
                <div className="p-3.5 bg-zinc-50 rounded-2xl border border-zinc-200 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-zinc-950 uppercase mb-1">
                      Order ID (if applicable)
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. QP-94820"
                      value={details}
                      onChange={(e) => setDetails(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-zinc-300 text-xs text-gray-900 bg-white focus:outline-none focus:border-black"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-zinc-950 uppercase mb-1">
                      Delivery Address / Area
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Bilram Gate, Kasganj"
                      value={pincode}
                      onChange={(e) => setPincode(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-zinc-300 text-xs text-gray-900 bg-white focus:outline-none focus:border-black"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase mb-1">
                  Your Message / Requirement Details *
                </label>
                <textarea
                  required
                  rows={3}
                  placeholder="Please describe your query, location, or questions..."
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl border border-gray-300 text-sm focus:outline-none focus:border-black bg-white"
                />
              </div>

              {/* Consultation Option Checkbox */}
              <label className="flex items-center gap-2.5 cursor-pointer select-none p-3 rounded-xl border border-zinc-200 hover:border-black bg-zinc-50 transition-all">
                <input
                  type="checkbox"
                  checked={isConsultation}
                  onChange={(e) => setIsConsultation(e.target.checked)}
                  className="size-4 rounded text-emerald-600 focus:ring-emerald-500 border-zinc-400 accent-[#1A7A3C]"
                />
                <span className="text-xs font-bold text-black">
                  Request Expert Consultation &amp; Callback
                </span>
              </label>

              {/* Official Office Footer Stamp */}
              <div className="p-3 bg-gray-50 rounded-xl border border-gray-200/80 flex flex-col sm:flex-row items-start sm:items-center justify-between text-[11px] text-gray-500 gap-2">
                <div>
                  <span className="font-black text-gray-900 block">QUICKPRESS TECHNOLOGIES PRIVATE LIMITED</span>
                  <span>C/O Dhani Ram, Jail Road Nagla Baini, Kasganj, Etah, UP - 207123</span>
                </div>
                <div className="text-right sm:text-right font-semibold text-black">
                  official.quickpress@gmail.com
                </div>
              </div>

              <FormConsentCheckbox
                id="contact-modal-consent"
                checked={hasConsent}
                onChange={(val) => {
                  setHasConsent(val);
                  if (val) setConsentError(false);
                }}
                hasError={consentError}
              />
              {consentError && !hasConsent && (
                <p className="text-xs font-semibold text-rose-600">
                  Please tick the consent box above before submitting.
                </p>
              )}

              <div className="pt-2">
                <button
                  type="submit"
                  className="w-full py-4 rounded-full font-black text-black text-sm shadow-xl hover:scale-[1.01] transition-all cursor-pointer flex items-center justify-center gap-2 bg-[#22c55e] hover:bg-[#16a34a]"
                >
                  <span>Submit Inquiry →</span>
                </button>
                <p className="text-[11px] text-gray-500 text-center mt-2.5">
                  Your information will be used to respond to your request. See our{" "}
                  <a href="#privacy" onClick={onClose} className="text-black font-bold underline">
                    Privacy Policy
                  </a>{" "}
                  for more information.
                </p>
              </div>
            </form>
          </div>
        ) : (
          <div className="text-center py-8 space-y-4">
            <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-800 flex items-center justify-center mx-auto text-2xl font-black">
              ✓
            </div>
            <h3 className="text-2xl sm:text-3xl font-black text-gray-950">
              Inquiry Successfully Dispatched!
            </h3>
            <p className="text-sm text-gray-600 max-w-md mx-auto leading-relaxed">
              Thank you, <strong>{name}</strong>. Your inquiry for <strong>{inquiryType.toUpperCase()}</strong> has been routed directly to our operations desk. We will call you on <strong>{phone}</strong> and email <strong>{email}</strong> within 2 hours.
            </p>
            <div className="p-4 bg-emerald-50 rounded-2xl border border-emerald-100 max-w-sm mx-auto text-xs text-emerald-900 font-semibold">
              Support Reference: #QP-INQ-{Math.floor(100000 + Math.random() * 900000)}
            </div>
            <div className="pt-4">
              <button
                onClick={handleReset}
                className="px-8 py-3 rounded-full font-black text-white text-sm cursor-pointer shadow-md hover:scale-105 transition-all"
                style={{ background: GREEN }}
              >
                Close & Return
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Job Application Modal ───────────────────────────────────────────────────
export function JobApplyModal({
  job,
  isOpen,
  onClose,
  onShowToast,
}: {
  job: JobPosition | null;
  isOpen: boolean;
  onClose: () => void;
  onShowToast: (msg: string) => void;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [portfolio, setPortfolio] = useState("");
  const [note, setNote] = useState("");
  const [isConsultation, setIsConsultation] = useState(true);
  const [hasConsent, setHasConsent] = useState(false);
  const [consentError, setConsentError] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [isSubmitted, setIsSubmitted] = useState(false);

  if (!isOpen || !job) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasConsent) {
      setConsentError(true);
      return;
    }
    setConsentError(false);
    setSubmitError("");
    try {
      const res = await fetch(apiUrl("/api/public/careers/apply"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roleId: job.id,
          roleTitle: job.title,
          department: "General",
          applicantName: name,
          applicantEmail: email,
          applicantPhone: "+91 0000000000",
          resumeUrl: portfolio || "https://linkedin.com",
          portfolioLink: portfolio,
          applicantNote: note,
          isConsultation,
          consentAccepted: true,
          sourcePage: "careers_modal",
        }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => null);
        throw new Error(errData?.detail || "Unable to submit job application right now.");
      }
      setIsSubmitted(true);
      onShowToast(`Application submitted for ${job.title}!`);
    } catch (err) {
      setSubmitError(
        sanitizeWebsiteError(err, "Unable to submit application right now. Please try again.")
      );
    }
  };

  const handleResetAndClose = () => {
    setIsSubmitted(false);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60 animate-fade-in">
      <div className="bg-white rounded-t-3xl sm:rounded-3xl max-w-lg w-full p-5 sm:p-8 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-8 shadow-2xl border border-gray-100 relative animate-slide-up max-h-[92dvh] overflow-y-auto">
        <button
          onClick={handleResetAndClose}
          aria-label="Close job application modal"
          className="absolute top-4 right-4 w-10 h-10 flex items-center justify-center rounded-full text-gray-400 hover:text-gray-700 hover:bg-gray-100 cursor-pointer"
        >
          <IconClose className="w-5 h-5" />
        </button>

        {!isSubmitted ? (
          <div>
            <span className="text-xs font-mono font-bold text-black uppercase tracking-wider block mb-2">
              {job.dept} • {job.type}
            </span>
            <h3 className="text-2xl font-black text-gray-900 mb-1">Apply for {job.title}</h3>
            <p className="text-xs sm:text-sm text-gray-500 mb-5">
              {job.location} • {job.salary}
            </p>

            <form onSubmit={handleSubmit} className="space-y-3.5">
              {submitError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700">
                  {submitError}
                </div>
              )}
              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  placeholder="Taylor Smith"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl border border-gray-300 text-sm focus:outline-none focus:border-black"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase mb-1">Email Address</label>
                <input
                  type="email"
                  required
                  placeholder="taylor@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl border border-gray-300 text-sm focus:outline-none focus:border-black"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase mb-1">LinkedIn / Portfolio URL</label>
                <input
                  type="url"
                  placeholder="https://linkedin.com/in/taylorsmith"
                  value={portfolio}
                  onChange={(e) => setPortfolio(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl border border-gray-300 text-sm focus:outline-none focus:border-black"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase mb-1">Why QuickPress? (Optional)</label>
                <textarea
                  rows={2}
                  placeholder="Tell us about your experience..."
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl border border-gray-300 text-sm focus:outline-none focus:border-black"
                />
              </div>

              {/* Pre-Screening Consultation Checkbox */}
              <label className="flex items-center gap-2.5 cursor-pointer select-none p-3 rounded-xl border border-zinc-200 hover:border-black bg-zinc-50 transition-all">
                <input
                  type="checkbox"
                  checked={isConsultation}
                  onChange={(e) => setIsConsultation(e.target.checked)}
                  className="size-4 rounded text-emerald-600 focus:ring-emerald-500 border-zinc-400 accent-[#1A7A3C]"
                />
                <span className="text-xs font-bold text-slate-900">
                  Request Pre-Interview Consultation &amp; Culture Sync
                </span>
              </label>

              <FormConsentCheckbox
                id="job-modal-consent"
                checked={hasConsent}
                onChange={(val) => {
                  setHasConsent(val);
                  if (val) setConsentError(false);
                }}
                hasError={consentError}
                label="I agree to QuickPress Terms & Privacy Policy and give consent for QuickPress hiring review."
              />
              {consentError && !hasConsent && (
                <p className="text-xs font-semibold text-rose-600">
                  Please tick the consent box above before submitting.
                </p>
              )}

              <div className="pt-2">
                <button
                  type="submit"
                  className="w-full py-3.5 rounded-full font-black text-black text-sm shadow-md hover:scale-[1.02] transition-all cursor-pointer bg-[#22c55e] hover:bg-[#16a34a]"
                >
                  Submit Application →
                </button>
                <p className="text-[11px] text-gray-500 text-center mt-2.5">
                  Your information will be used to process your application. See our{" "}
                  <a href="#privacy" onClick={onClose} className="text-black font-bold underline">
                    Privacy Policy
                  </a>{" "}
                  for more information.
                </p>
              </div>
            </form>
          </div>
        ) : (
          <div className="text-center py-6">
            <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-800 flex items-center justify-center mx-auto mb-4 text-2xl font-bold">
              ✓
            </div>
            <h3 className="text-2xl font-black text-gray-900 mb-2">Application Received!</h3>
            <p className="text-sm text-gray-600 mb-6">
              Thank you for applying to <strong>{job.title}</strong>. Our hiring team will review your profile and contact <strong>{email}</strong> within 3 business days.
            </p>
            <button
              onClick={handleResetAndClose}
              className="px-8 py-3 rounded-full font-bold text-white text-sm cursor-pointer shadow-md"
              style={{ background: GREEN }}
            >
              Done
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Download App Modal ───────────────────────────────────────────────────────
export function DownloadAppModal({
  isOpen,
  onClose,
  onShowToast,
}: {
  isOpen: boolean;
  onClose: () => void;
  onShowToast: (msg: string) => void;
}) {
  const [phoneNumber, setPhoneNumber] = useState("");
  const [linkSent, setLinkSent] = useState(false);

  if (!isOpen) return null;

  const handleSendLink = (e: React.FormEvent) => {
    e.preventDefault();
    if (!phoneNumber) return;
    trackEvent("download_app_click", { app_type: "customer", channel: "sms_link" });
    setLinkSent(true);
    onShowToast(`App download link sent to ${phoneNumber}!`);
    setTimeout(() => {
      setLinkSent(false);
      onClose();
    }, 2000);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/65 animate-fade-in">
      <div className="bg-white rounded-t-3xl sm:rounded-3xl max-w-xl w-full p-5 sm:p-10 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-10 shadow-2xl border border-gray-100 relative animate-slide-up max-h-[92dvh] overflow-y-auto">
        <button
          onClick={onClose}
          className="absolute top-5 right-5 p-2.5 rounded-full text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors cursor-pointer"
        >
          <IconClose className="w-5 h-5" />
        </button>

        <div className="text-center space-y-3 mb-8">
          <h3 className="text-2xl sm:text-4xl font-black text-gray-950">
            Download the QuickPress App
          </h3>
          <p className="text-xs sm:text-sm text-gray-500 max-w-md mx-auto leading-relaxed">
            Experience effortless laundry scheduling, instant package delivery, and live GPS driver tracking right from your pocket.
          </p>
        </div>

        {/* App Store & Play Store Download Buttons */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-8">
          {/* Apple App Store */}
          <a
            href={APP_STORE_CUSTOMER_URL || CUSTOMER_WEB_APP_URL}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => {
              trackEvent("download_app_click", { app_type: "customer", store: "app_store" });
              onShowToast(APP_STORE_CUSTOMER_URL ? "Redirecting to Apple App Store..." : "Opening QuickPress Instant App...");
            }}
            className="flex items-center gap-3.5 p-4 rounded-2xl bg-white text-gray-950 border-2 border-zinc-200 hover:border-black transition-all shadow-sm hover:shadow-md hover:scale-[1.02] cursor-pointer group"
          >
            <IconApple className="w-8 h-8 text-gray-950 shrink-0 group-hover:scale-110 transition-transform" />
            <div className="text-left">
              <span className="text-[10px] uppercase font-semibold text-gray-500 block leading-tight">
                Download on the
              </span>
              <span className="text-sm font-black text-gray-950 block">
                {APP_STORE_CUSTOMER_URL ? "Apple App Store" : "iOS & Web App"}
              </span>
            </div>
          </a>

          {/* Google Play Store */}
          <a
            href={PLAY_STORE_CUSTOMER_URL || APK_CUSTOMER_DOWNLOAD_URL}
            {...(PLAY_STORE_CUSTOMER_URL ? { target: "_blank", rel: "noopener noreferrer" } : { download: "QuickPress-Customer.apk" })}
            onClick={(e) => {
              trackEvent("download_app_click", { app_type: "customer", store: "play_store" });
              if (isAndroidDevice()) {
                e.preventDefault();
                triggerInstantAppLaunch();
              } else {
                onShowToast(PLAY_STORE_CUSTOMER_URL ? "Opening QuickPress on Google Play..." : "Downloading QuickPress Customer APK...");
              }
            }}
            className="flex items-center gap-3.5 p-4 rounded-2xl bg-white text-gray-950 border-2 border-zinc-200 hover:border-black transition-all shadow-sm hover:shadow-md hover:scale-[1.02] cursor-pointer group"
          >
            <IconGooglePlay className="w-8 h-8 text-black shrink-0 group-hover:scale-110 transition-transform" />
            <div className="text-left">
              <span className="text-[10px] uppercase font-semibold text-gray-500 block leading-tight">
                GET IT ON
              </span>
              <span className="text-sm font-black text-gray-950 block">
                {PLAY_STORE_CUSTOMER_URL ? "Google Play Store" : "Android Direct APK"}
              </span>
            </div>
          </a>
        </div>

        {/* QR Code & SMS Link Box */}
        <div className="bg-slate-50 text-gray-950 rounded-2xl p-6 border-2 border-zinc-200 hover:border-black grid sm:grid-cols-12 gap-6 items-center mb-6 transition-all">
          <div className="sm:col-span-4 flex flex-col items-center justify-center p-3 bg-white rounded-xl shadow-xs border border-gray-200 text-center">
            {/* SVG Visual QR Code */}
            <svg className="w-24 h-24 text-gray-950" viewBox="0 0 100 100" fill="currentColor">
              {/* Corner 1 */}
              <rect x="5" y="5" width="30" height="30" rx="4" fill="none" stroke="currentColor" strokeWidth="6" />
              <rect x="13" y="13" width="14" height="14" rx="2" />
              {/* Corner 2 */}
              <rect x="65" y="5" width="30" height="30" rx="4" fill="none" stroke="currentColor" strokeWidth="6" />
              <rect x="73" y="13" width="14" height="14" rx="2" />
              {/* Corner 3 */}
              <rect x="5" y="65" width="30" height="30" rx="4" fill="none" stroke="currentColor" strokeWidth="6" />
              <rect x="13" y="73" width="14" height="14" rx="2" />
              {/* Data pattern squares */}
              <rect x="42" y="10" width="6" height="6" />
              <rect x="52" y="10" width="6" height="6" />
              <rect x="42" y="24" width="6" height="6" />
              <rect x="10" y="45" width="6" height="6" />
              <rect x="25" y="45" width="6" height="6" />
              <rect x="40" y="40" width="20" height="20" rx="3" fill="#000000" />
              <rect x="70" y="45" width="6" height="6" />
              <rect x="85" y="45" width="6" height="6" />
              <rect x="42" y="70" width="6" height="6" />
              <rect x="52" y="80" width="6" height="6" />
              <rect x="70" y="70" width="10" height="10" rx="2" />
              <rect x="85" y="85" width="10" height="10" rx="2" />
            </svg>
            <span className="text-[10px] font-bold text-gray-800 mt-1 uppercase tracking-wider">
              Scan with Camera
            </span>
          </div>

          <div className="sm:col-span-8 space-y-3">
            <h4 className="font-bold text-gray-950 text-sm">
              Scan QR code to install or get direct SMS link
            </h4>
            <form onSubmit={handleSendLink} className="flex gap-2">
              <input
                type="tel"
                placeholder="+91 98765 43210"
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                className="flex-1 px-3.5 py-2.5 rounded-xl bg-white border border-gray-300 text-gray-900 placeholder:text-gray-400 text-xs focus:outline-none focus:border-black"
              />
              <button
                type="submit"
                className="px-4 py-2.5 rounded-xl bg-[#22c55e] text-black font-black text-xs hover:bg-[#16a34a] transition-all cursor-pointer shrink-0"
              >
                {linkSent ? "Link Sent ✓" : "Send Link"}
              </button>
            </form>
            <p className="text-[10px] text-zinc-500">
              Free download • Compatible with iOS 15.0+ and Android 9.0+
            </p>
          </div>
        </div>

        {/* Feature Highlights */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 text-center text-xs">
          {[
            { title: "Live GPS Tracking", desc: "Watch courier in real-time" },
            { title: "1-Click Reorder", desc: "Saved care preferences" },
            { title: "Digital Receipts", desc: "Itemized garment counts" },
            { title: "Exclusive Offers", desc: "App-only promo codes" },
          ].map((item) => (
            <div key={item.title} className="p-2.5 bg-gray-50 rounded-xl border border-gray-100">
              <p className="font-bold text-gray-900 text-[11px]">{item.title}</p>
              <p className="text-[9px] text-gray-500">{item.desc}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ─── Service Detail Modal ─────────────────────────────────────────────────────
export function ServiceDetailModal({
  service,
  onClose,
  onBook,
}: {
  service: ServiceInfo | null;
  onClose: () => void;
  onBook: (serviceId: string) => void;
}) {
  if (!service) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60 animate-fade-in">
      <div className="bg-white rounded-t-3xl sm:rounded-3xl max-w-lg w-full p-5 sm:p-8 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-8 shadow-2xl border border-gray-100 relative animate-slide-up max-h-[92dvh] overflow-y-auto">
        <button
          onClick={onClose}
          className="absolute top-5 right-5 p-2 rounded-full text-gray-400 hover:text-gray-700 hover:bg-gray-100 cursor-pointer"
        >
          <IconClose className="w-5 h-5" />
        </button>

        <span
          className="text-xs font-black uppercase tracking-widest px-3 py-1 rounded-full inline-block mb-3"
          style={{ background: service.bgLight, color: service.accentColor }}
        >
          {service.category}
        </span>

        <h3 className="text-2xl font-black text-gray-900 mb-2">{service.title}</h3>
        <p className="text-sm text-gray-600 leading-relaxed mb-6">{service.tagline}</p>

        <div className="space-y-3 mb-6 bg-gray-50 p-4 rounded-2xl border border-gray-100">
          <h4 className="text-xs font-bold text-gray-400 uppercase tracking-wider">What's Included:</h4>
          <ul className="space-y-2 text-xs sm:text-sm text-gray-700">
            {service.features.map((f) => (
              <li key={f} className="flex items-center gap-2.5">
                <span
                  className="w-4 h-4 rounded-full flex items-center justify-center text-white shrink-0"
                  style={{ background: service.accentColor }}
                >
                  <IconCheck className="w-2.5 h-2.5" />
                </span>
                <span>{f}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="flex items-center justify-between pt-4 border-t border-gray-100">
          <div>
            <span className="text-[10px] uppercase font-bold text-gray-400 block">Service Speed</span>
            <span className="text-xs sm:text-sm font-black text-gray-900">
              {service.turnaround}
            </span>
          </div>

          <button
            onClick={() => {
              onClose();
              onBook(service.id);
            }}
            className="px-6 py-3 rounded-full font-bold text-white text-sm shadow-md hover:scale-105 transition-all cursor-pointer"
            style={{ background: service.accentColor }}
          >
            Get on App →
          </button>
        </div>
      </div>
    </div>
  );
}





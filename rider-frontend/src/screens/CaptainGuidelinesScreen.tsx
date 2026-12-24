import React, { useEffect, useState } from "react";
import {
  ArrowLeft,
  BadgeCheck,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  Download,
  FileCheck2,
  FileText,
  Globe,
  HelpCircle,
  Info,
  Lock,
  Mail,
  MapPin,
  Phone,
  Printer,
  RotateCcw,
  Scale,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  X,
  Zap,
} from "lucide-react";
import { toast } from "sonner";
import {
  fetchCaptainGuidelines,
  fetchPublicLegalDoc,
  type CaptainGuidelinesResponse,
  type PublicLegalDoc,
  CAPTAIN_SUPPORT_EMAIL,
  CAPTAIN_SUPPORT_EMAIL_OFFICIAL,
} from "../api/rider/rider-support-api";
import { apiGetJson } from "../api/core/transport";
import { triggerHaptic } from "../lib/captain-audio";
import { useLanguage } from "../lib/i18n";
import { CaptainTutorialCardsModal } from "../components/tutorial/CaptainSpotlightTour";

interface CaptainGuidelinesScreenProps {
  onBack: () => void;
  onOpenSupport?: () => void;
}

export const CaptainGuidelinesScreen: React.FC<CaptainGuidelinesScreenProps> = ({
  onBack,
  onOpenSupport,
}) => {
  const { t } = useLanguage();
  const [activeTab, setActiveTab] = useState<"sop" | "privacy" | "conduct">("sop");
  const [searchQuery, setSearchQuery] = useState("");
  const [openSopIdx, setOpenSopIdx] = useState<number>(0);
  const [openConductIdx, setOpenConductIdx] = useState<number>(0);
  const [isTutorialOpen, setIsTutorialOpen] = useState(false);
  const [privacyDoc, setPrivacyDoc] = useState<PublicLegalDoc | null>(null);
  const [loadingDoc, setLoadingDoc] = useState(false);
  const [guidelinesData, setGuidelinesData] = useState<CaptainGuidelinesResponse | null>(null);
  const [companyProfile, setCompanyProfile] = useState<any>(null);

  // Load Legal Privacy Policy & Guidelines from backend
  useEffect(() => {
    apiGetJson<any>("/api/public/company-legal-profile", { anonymous: true })
      .then((res) => setCompanyProfile(res))
      .catch(() => null);

    setLoadingDoc(true);
    fetchPublicLegalDoc("privacy-policy")
      .then((doc) => {
        if (doc && doc.content) setPrivacyDoc(doc);
      })
      .catch((err) => {
        console.warn("Could not load backend privacy policy:", err);
      })
      .finally(() => setLoadingDoc(false));

    fetchCaptainGuidelines()
      .then((data) => {
        if (data) setGuidelinesData(data);
      })
      .catch(() => {});
  }, []);

  const handlePrint = () => {
    triggerHaptic(20);
    if (typeof window !== "undefined") {
      window.print();
    }
  };

  return (
    <div
      className="relative flex flex-col w-full min-h-[100dvh] max-w-md mx-auto bg-[#F4F5F7] text-zinc-900 select-none font-sans"
      style={{ paddingBottom: "max(env(safe-area-inset-bottom, 0px) + 24px, 40px)" }}
    >
      {/* 1. Sticky Header with Back Button */}
      <header
        className="sticky top-0 z-30 flex items-center justify-between px-4 pb-3 bg-white border-b border-zinc-200/80 shadow-2xs shrink-0"
        style={{ paddingTop: "max(calc(env(safe-area-inset-top, 0px) + 12px), 48px)" }}
      >
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              triggerHaptic(20);
              onBack();
            }}
            className="p-2 -ml-1 text-zinc-700 hover:text-zinc-950 hover:bg-zinc-100 rounded-full active:scale-95 transition-all cursor-pointer"
            aria-label={t("common.back", "Back")}
          >
            <ArrowLeft className="size-5" />
          </button>
          <div>
            <h1 className="text-base font-black text-zinc-900 tracking-tight leading-tight">
              {t("Captain Guidelines & Policy")}
            </h1>
            <p className="text-[10px] font-semibold text-emerald-600 flex items-center gap-1">
              <ShieldCheck className="size-3" />
              <span>{t("QuickPress Official Compliance")}</span>
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handlePrint}
          className="p-2 text-zinc-600 hover:text-zinc-900 bg-zinc-100 hover:bg-zinc-200 rounded-full transition-all active:scale-95"
          title={t("Print / Save PDF")}
          aria-label={t("Print / Save PDF")}
        >
          <Printer className="size-4" />
        </button>
      </header>

      {/* 2. Top Search + Segmented Navigation Tabs */}
      <div className="sticky top-[57px] z-20 bg-white/95 backdrop-blur-md px-4 py-2.5 border-b border-zinc-200/70 shadow-2xs space-y-2">
        <div className="relative">
          <Search className="size-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t("Search SOPs, OTP rules, COD cap, privacy...")}
            className="w-full h-9 pl-9 pr-8 rounded-xl border border-zinc-200 bg-[#F8F9FA] text-xs font-semibold text-zinc-900 focus:outline-none focus:border-zinc-900"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-800 cursor-pointer"
              aria-label={t("Clear search")}
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>

        <div className="grid grid-cols-3 gap-1.5 text-xs font-extrabold">
          <button
            type="button"
            onClick={() => {
              triggerHaptic(15);
              setActiveTab("sop");
            }}
            className={`py-2 px-1 text-center rounded-xl transition-all cursor-pointer ${
              activeTab === "sop"
                ? "bg-zinc-950 text-white shadow-xs"
                : "bg-zinc-100 text-zinc-600 hover:text-zinc-900"
            }`}
          >
            {t("Standard SOPs")}
          </button>
          <button
            type="button"
            onClick={() => {
              triggerHaptic(15);
              setActiveTab("privacy");
            }}
            className={`py-2 px-1 text-center rounded-xl transition-all cursor-pointer ${
              activeTab === "privacy"
                ? "bg-zinc-950 text-white shadow-xs"
                : "bg-zinc-100 text-zinc-600 hover:text-zinc-900"
            }`}
          >
            {t("Privacy Policy")}
          </button>
          <button
            type="button"
            onClick={() => {
              triggerHaptic(15);
              setActiveTab("conduct");
            }}
            className={`py-2 px-1 text-center rounded-xl transition-all cursor-pointer ${
              activeTab === "conduct"
                ? "bg-zinc-950 text-white shadow-xs"
                : "bg-zinc-100 text-zinc-600 hover:text-zinc-900"
            }`}
          >
            {t("Code of Conduct")}
          </button>
        </div>
      </div>

      {/* 3. Main Content Body */}
      <div className="p-4 space-y-4">
        {/* Captain Gold Standards Banner */}
        <div className="rounded-3xl border border-[#D2E3FC] bg-[#E8F0FE] p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-blue-900/75">
              {t("Captain Gold Standards")}
            </span>
            <span className="px-2 py-0.5 rounded-full bg-white text-[10px] font-extrabold text-zinc-950 border border-[#D2E3FC]">
              {t("Official Handbook")}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1.5 text-center text-[11px]">
            <div className="bg-white rounded-xl p-2 border border-[#D2E3FC]">
              <p className="font-extrabold text-zinc-950">100%</p>
              <p className="text-[10px] text-zinc-500">{t("Dual OTP")}</p>
            </div>
            <div className="bg-white rounded-xl p-2 border border-[#D2E3FC]">
              <p className="font-extrabold text-zinc-950 tabular-nums">₹3,000</p>
              <p className="text-[10px] text-zinc-500">{t("COD Cap")}</p>
            </div>
            <div className="bg-white rounded-xl p-2 border border-[#D2E3FC]">
              <p className="font-extrabold text-emerald-700">{t("Zero")}</p>
              <p className="text-[10px] text-zinc-500">{t("Damage Goal")}</p>
            </div>
          </div>
        </div>
        {/* ======================================================== */}
        {/* TAB 1: QUICKPRESS OFFICIAL PRIVACY POLICY                */}
        {/* ======================================================== */}
        {activeTab === "privacy" && (
          <div className="space-y-3.5 animate-in fade-in duration-200">
            {/* Document Meta Header Card */}
            <div className="rounded-3xl border border-emerald-200/80 bg-gradient-to-br from-emerald-50/70 via-white to-emerald-50/40 p-4 shadow-xs space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-black tracking-wider uppercase bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full flex items-center gap-1">
                  <BadgeCheck className="size-3" />
                  {t("Official Compliance Document")}
                </span>
                <span className="text-[10px] font-bold text-zinc-500">
                  {t("Version 1.0 · Aug 2026")}
                </span>
              </div>
              <h2 className="text-base font-black text-zinc-900 leading-tight">
                {t("QuickPress Privacy & Data Protection Policy")}
              </h2>
              <p className="text-xs font-medium text-zinc-600 leading-relaxed">
                {t("This policy explains how QuickPress Logistics collects, uses, encrypts, and protects your personal data across our Captain Fleet Network, matching customer delivery standards.")}
              </p>
            </div>

            {/* Core Privacy Assurances for Captains */}
            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-2xl border border-zinc-200/80 bg-white p-3 space-y-1">
                <div className="size-8 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center">
                  <MapPin className="size-4" />
                </div>
                <h4 className="text-xs font-black text-zinc-900">{t("GPS Duty Tracking")}</h4>
                <p className="text-[11px] text-zinc-500 leading-snug">
                  {t("GPS location is only tracked while you are ON DUTY to assign nearby trips and provide customer safety tracking.")}
                </p>
              </div>

              <div className="rounded-2xl border border-zinc-200/80 bg-white p-3 space-y-1">
                <div className="size-8 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center">
                  <Lock className="size-4" />
                </div>
                <h4 className="text-xs font-black text-zinc-900">{t("Encrypted KYC Data")}</h4>
                <p className="text-[11px] text-zinc-500 leading-snug">
                  {t("Aadhaar, Driving License, and RC records are encrypted with 256-bit TLS and never sold to third parties.")}
                </p>
              </div>

              <div className="rounded-2xl border border-zinc-200/80 bg-white p-3 space-y-1">
                <div className="size-8 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center">
                  <Sparkles className="size-4" />
                </div>
                <h4 className="text-xs font-black text-zinc-900">{t("Zero Commission")}</h4>
                <p className="text-[11px] text-zinc-500 leading-snug">
                  {t("100% of delivery earnings & customer tips reach your wallet directly without hidden commission cuts.")}
                </p>
              </div>

              <div className="rounded-2xl border border-zinc-200/80 bg-white p-3 space-y-1">
                <div className="size-8 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center">
                  <Scale className="size-4" />
                </div>
                <h4 className="text-xs font-black text-zinc-900">{t("Account Control")}</h4>
                <p className="text-[11px] text-zinc-500 leading-snug">
                  {t("You maintain full rights to inspect, update, or permanently delete your rider account via DOB verification.")}
                </p>
              </div>
            </div>

            {/* Full Policy Body Sections */}
            <div className="rounded-3xl border border-zinc-200/80 bg-white p-4 shadow-xs space-y-3.5 text-xs text-zinc-700 leading-relaxed">
              <div>
                <h3 className="text-sm font-black text-zinc-900 mb-1">{t("1. Information We Collect")}</h3>
                <ul className="list-disc pl-4 space-y-1 text-zinc-600">
                  <li><strong>{t("Account Identity:")}</strong> {t("Mobile phone number, full name, selfie photo, and email address.")}</li>
                  <li><strong>{t("Government KYC Documents:")}</strong> {t("Driving License, Vehicle RC, Aadhaar Card, and PAN Card strictly for partner verification and road safety compliance.")}</li>
                  <li><strong>{t("Bank Details:")}</strong> {t("Bank account number and IFSC code for direct settlement payouts.")}</li>
                  <li><strong>{t("Live Location & Device Data:")}</strong> {t("Real-time GPS coordinates while on duty, device model, and network state for battery & dispatch optimization.")}</li>
                </ul>
              </div>

              <div className="border-t border-zinc-100 pt-3">
                <h3 className="text-sm font-black text-zinc-900 mb-1">{t("2. How We Use Your Information")}</h3>
                <ul className="list-disc pl-4 space-y-1 text-zinc-600">
                  <li>{t("To assign pickup and delivery dispatches in your active service zone.")}</li>
                  <li>{t("To authenticate your sessions securely via OTP verification.")}</li>
                  <li>{t("To calculate accurate distance-based trip payouts and process daily settlements.")}</li>
                  <li>{t("To verify doorstep garment handovers via customer OTP verification.")}</li>
                </ul>
              </div>

              <div className="border-t border-zinc-100 pt-3">
                <h3 className="text-sm font-black text-zinc-900 mb-1">{t("3. Data Sharing Restrictions")}</h3>
                <p className="text-zinc-600">
                  {t("QuickPress strictly complies with Indian data protection laws. We never sell, rent, or trade partner data. Data is shared exclusively with:")}
                </p>
                <ul className="list-disc pl-4 space-y-1 text-zinc-600 mt-1">
                  <li><strong>{t("Customers & Store Partners:")}</strong> {t("Only your first name, vehicle number, and active trip location during active dispatches.")}</li>
                  <li><strong>{t("Banking Partners:")}</strong> {t("For direct settlement transfers into your designated bank account.")}</li>
                  <li><strong>{t("Law Enforcement Authorities:")}</strong> {t("Solely upon lawful statutory directives or court orders.")}</li>
                </ul>
              </div>

              <div className="border-t border-zinc-100 pt-3">
                <h3 className="text-sm font-black text-zinc-900 mb-1">{t("4. Data Retention & Permanent Deletion")}</h3>
                <p className="text-zinc-600">
                  {t("Captains have the absolute right to delete their account at any time directly through")} <strong>{t("Profile > Delete Rider Account")}</strong> {t("with their registered Date of Birth. All personal and identity records are irreversibly purged within 30 days, retaining only legally mandated financial settlement receipts.")}
                </p>
              </div>

              {/* Legal Entity Card */}
              <div className="border-t border-zinc-100 pt-3 bg-zinc-50 rounded-2xl p-3 border border-zinc-200/70 space-y-1 text-[11px]">
                <p className="font-black text-zinc-900">{t("Legal Entity & Nodal Office:")}</p>
                <p className="text-zinc-600">
                  <strong>{t("Company:")}</strong> {companyProfile?.legalName || "QuickPress"}
                  {companyProfile?.cin ? ` (CIN: ${companyProfile.cin})` : ""}
                </p>
                <p className="text-zinc-600">
                  <strong>{t("Registered Office:")}</strong> {companyProfile?.registeredAddress || t("Platform Operations Desk")}
                </p>
                <p className="text-zinc-600">
                  <strong>{t("Official Legal Email:")}</strong>{" "}
                  <a href={`mailto:${CAPTAIN_SUPPORT_EMAIL_OFFICIAL}`} className="text-blue-600 font-bold underline">
                    {CAPTAIN_SUPPORT_EMAIL_OFFICIAL}
                  </a>
                </p>
              </div>

              {/* Action Buttons to Read Full Legal Document or Open Website */}
              <div className="pt-1 flex items-center gap-2">
                <a
                  href="/legal/privacy-policy"
                  className="flex-1 py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black text-center shadow-xs flex items-center justify-center gap-1.5 transition active:scale-98 cursor-pointer"
                >
                  <FileText className="size-3.5" />
                  <span>{t("Read Full Legal Document")}</span>
                </a>
                <a
                  href="https://withquickpress.com/#privacy"
                  target="_blank"
                  rel="noreferrer"
                  className="py-2.5 px-3 rounded-xl bg-zinc-100 hover:bg-zinc-200 text-zinc-800 text-xs font-bold text-center border border-zinc-300 flex items-center gap-1.5 transition active:scale-98 cursor-pointer"
                  title={t("Open Official Website")}
                >
                  <Globe className="size-3.5 text-emerald-600" />
                  <span>{t("Website")}</span>
                </a>
              </div>
            </div>
          </div>
        )}

        {/* ======================================================== */}
        {/* TAB 2: CAPTAIN DELIVERY SOP (STEP-BY-STEP WORKFLOW)      */}
        {/* ======================================================== */}
        {activeTab === "sop" && (
          <div className="space-y-3.5 animate-in fade-in duration-200">
            {/* SOP Banner */}
            <div className="rounded-3xl border border-blue-200/80 bg-gradient-to-br from-blue-50/70 via-white to-blue-50/40 p-4 shadow-xs space-y-2">
              <span className="text-[10px] font-black uppercase tracking-wider bg-blue-100 text-blue-800 px-2 py-0.5 rounded-full">
                {t("5-Step Standard Operating Procedure")}
              </span>
              <h2 className="text-base font-black text-zinc-900 leading-tight">
                {t("QuickPress Zero-Commission Delivery SOP")}
              </h2>
              <p className="text-xs text-zinc-600 leading-relaxed">
                {t("Follow these 5 steps to maintain a 5.0 Star Captain rating, ensure customer satisfaction, and earn instant daily payouts.")}
              </p>
            </div>

            {/* Accordion SOP Cards with Search Filter */}
            <div className="space-y-2.5">
              {(() => {
                const q = searchQuery.trim().toLowerCase();
                const allSops = [
                  {
                    step: 1,
                    badge: t("CUSTOMER PICKUP"),
                    title: t("Doorstep Garment Pickup & OTP"),
                    desc: t("Reach the customer doorstep promptly. Inspect clothes, confirm item count with the customer, and input the 6-digit Customer Pickup OTP before packing clothes in the delivery bag."),
                    tip: t("Never take clothes without verifying the Pickup OTP."),
                  },
                  {
                    step: 2,
                    badge: t("STORE HANDOVER"),
                    title: t("Safe Drop at Partner Laundry Store"),
                    desc: t("Transport garments safely to the assigned partner store. Tap 'Arrived at Store & Handover'. The store partner counts items and starts washing processing."),
                    tip: t("Partner cannot start garment washing until you swipe store arrival."),
                  },
                  {
                    step: 3,
                    badge: t("SPLIT TRIP OPTION"),
                    title: t("Store Opt-Out & 75% Payout Choice"),
                    desc: t("Need to end your shift or take a break? Tap 'Leave Trip at Store' to collect 75% net pickup payout immediately. The return delivery leg is reassigned to another captain with a +20% bonus."),
                    tip: t("Full flexibility to work on your own timetable."),
                  },
                  {
                    step: 4,
                    badge: t("DISPATCH HANDOVER"),
                    title: t("Partner Store Dispatch Handover"),
                    desc: t("When clothes are washed, dried, ironed, and bagged, pick up the package from the store using the Partner Dispatch OTP."),
                    tip: t("Verify hanger counts and garment tags match the order slip."),
                  },
                  {
                    step: 5,
                    badge: t("DOORSTEP DELIVERY"),
                    title: t("Customer Delivery & Instant Payout"),
                    desc: t("Hand over fresh clothes cleanly to the customer, enter the 6-digit Customer Delivery OTP, and watch your 100% net earnings instantly credit to your wallet."),
                    tip: t("0% Commission — 100% of delivery fees & tips belong to you."),
                  },
                ];
                const filtered = allSops.filter(
                  (item) =>
                    !q ||
                    item.title.toLowerCase().includes(q) ||
                    item.desc.toLowerCase().includes(q) ||
                    item.badge.toLowerCase().includes(q)
                );
                if (filtered.length === 0) {
                  return (
                    <div className="rounded-2xl border border-zinc-200/80 bg-white p-5 text-center text-xs font-semibold text-zinc-500">
                      {t("No matching SOPs found.")}
                    </div>
                  );
                }
                return filtered.map((item, idx) => {
                  const isOpen = q.length > 0 || openSopIdx === idx;
                  return (
                    <div
                      key={item.step}
                      className="rounded-2xl border border-zinc-200/80 bg-white shadow-xs overflow-hidden"
                    >
                      <button
                        type="button"
                        onClick={() => setOpenSopIdx(openSopIdx === idx ? -1 : idx)}
                        className="w-full p-3.5 flex items-center justify-between gap-2.5 text-left cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="flex size-7 items-center justify-center rounded-xl bg-zinc-950 text-white font-extrabold text-[11px] shrink-0 tabular-nums">
                            {String(item.step).padStart(2, "0")}
                          </span>
                          <div className="min-w-0">
                            <h4 className="text-xs font-extrabold text-zinc-950 truncate">{item.title}</h4>
                            <span className="text-[10px] font-bold text-blue-800">{item.badge}</span>
                          </div>
                        </div>
                        <span className="text-[11px] font-extrabold text-zinc-400 shrink-0">
                          {isOpen ? t("Less") : t("View")}
                        </span>
                      </button>
                      {isOpen && (
                        <div className="px-3.5 pb-3.5 pt-2 border-t border-zinc-100 space-y-2">
                          <p className="text-xs text-zinc-600 leading-relaxed">{item.desc}</p>
                          <div className="p-2 rounded-xl bg-[#F8F9FA] border border-zinc-100 text-[11px] font-bold text-zinc-700 flex items-center gap-1.5">
                            <Sparkles className="size-3.5 text-amber-500 shrink-0" />
                            <span>{item.tip}</span>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                });
              })()}
            </div>
          </div>
        )}

        {/* ======================================================== */}
        {/* TAB 3: PARTNER CODE OF CONDUCT & SAFETY                  */}
        {/* ======================================================== */}
        {activeTab === "conduct" && (
          <div className="space-y-3.5 animate-in fade-in duration-200">
            <div className="rounded-3xl border border-purple-200/80 bg-gradient-to-br from-purple-50/70 via-white to-purple-50/40 p-4 shadow-xs space-y-2">
              <span className="text-[10px] font-black uppercase tracking-wider bg-purple-100 text-purple-800 px-2 py-0.5 rounded-full">
                {t("Professional Ethics & Safety Standards")}
              </span>
              <h2 className="text-base font-black text-zinc-900 leading-tight">
                {t("QuickPress Captain Code of Conduct")}
              </h2>
              <p className="text-xs text-zinc-600 leading-relaxed">
                {t("As the face of QuickPress to our customers and partner stores, every captain adheres to these core ethical and safety rules.")}
              </p>
            </div>

            <div className="space-y-2.5">
              {(() => {
                const q = searchQuery.trim().toLowerCase();
                const rules = [
                  {
                    num: "01",
                    tag: t("Courtesy"),
                    title: t("Polite & Respectful Communication"),
                    desc: t("Greet customers with a polite \"Namaste / Good Day\". Maintain professional courtesy at all times during pickups and handovers."),
                    tip: t("High customer ratings unlock weekly Mega Bonus tiers."),
                  },
                  {
                    num: "02",
                    tag: t("Safety"),
                    title: t("Road Safety & Helmet Mandatory"),
                    desc: t("Wearing an ISI-marked helmet is mandatory for every trip. Obey speed limits and traffic lights. Never use phone while driving."),
                    tip: t("Active duty rides are protected under QuickPress safety cover."),
                  },
                  {
                    num: "03",
                    tag: t("Privacy"),
                    title: t("Zero Tolerance for Harassment"),
                    desc: t("Customer phone numbers and addresses are strictly for active order navigation. Never contact a customer after delivery completion."),
                    tip: t("Phone numbers remain privacy-masked after order closure."),
                  },
                  {
                    num: "04",
                    tag: t("Integrity"),
                    title: t("No Cash Extortion or Extra Demands"),
                    desc: t("Never ask for extra fees or tips. All delivery fees are transparently handled through the QuickPress platform."),
                    tip: t("Keep COD float under ₹3,000 cap via instant Wallet UPI deposit."),
                  },
                ].filter(
                  (r) =>
                    !q ||
                    r.title.toLowerCase().includes(q) ||
                    r.desc.toLowerCase().includes(q) ||
                    r.tag.toLowerCase().includes(q)
                );
                if (rules.length === 0) {
                  return (
                    <div className="rounded-2xl border border-zinc-200/80 bg-white p-5 text-center text-xs font-semibold text-zinc-500">
                      {t("No matching conduct rules found.")}
                    </div>
                  );
                }
                return rules.map((r, idx) => {
                  const isOpen = q.length > 0 || openConductIdx === idx;
                  return (
                    <div
                      key={r.num}
                      className="rounded-2xl border border-zinc-200/80 bg-white shadow-xs overflow-hidden"
                    >
                      <button
                        type="button"
                        onClick={() => setOpenConductIdx(openConductIdx === idx ? -1 : idx)}
                        className="w-full p-3.5 flex items-center justify-between gap-2.5 text-left cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="flex size-7 items-center justify-center rounded-xl bg-zinc-950 text-white font-extrabold text-[11px] shrink-0 tabular-nums">
                            {r.num}
                          </span>
                          <div className="min-w-0">
                            <h4 className="text-xs font-extrabold text-zinc-950 truncate">{r.title}</h4>
                            <span className="text-[10px] font-bold text-blue-800">{r.tag}</span>
                          </div>
                        </div>
                        <span className="text-[11px] font-extrabold text-zinc-400 shrink-0">
                          {isOpen ? t("Less") : t("View")}
                        </span>
                      </button>
                      {isOpen && (
                        <div className="px-3.5 pb-3.5 pt-2 border-t border-zinc-100 space-y-2">
                          <p className="text-xs text-zinc-600 leading-relaxed">{r.desc}</p>
                          <div className="p-2 rounded-xl bg-[#F8F9FA] border border-zinc-100 text-[11px] font-bold text-zinc-700">
                            {r.tip}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                });
              })()}
            </div>
          </div>
        )}

        {/* 4. Bottom Tutorial & Support CTA Card */}
        <div className="rounded-3xl border border-zinc-200/90 bg-white p-4 shadow-xs space-y-2 text-center">
          <p className="text-xs font-black text-zinc-900">{t("Need a quick walkthrough or policy help?")}</p>
          <p className="text-[11px] text-zinc-500">
            {t("Our Fleet Operations Team is available 24/7 to support you.")}
          </p>
          <button
            type="button"
            onClick={() => {
              triggerHaptic(20);
              setIsTutorialOpen(true);
            }}
            className="w-full py-2.5 bg-[#05AC5F] hover:bg-[#048A4C] text-white font-black text-xs rounded-xl shadow-xs active:scale-98 transition-all flex items-center justify-center gap-2 cursor-pointer mt-1"
          >
            <BookOpen className="size-4" />
            <span>{t("Open Interactive Duty Tutorial (5 Steps)")}</span>
          </button>
          {onOpenSupport && (
            <button
              type="button"
              onClick={() => {
                triggerHaptic(20);
                onOpenSupport();
              }}
              className="w-full py-2.5 bg-zinc-900 hover:bg-zinc-800 text-white font-black text-xs rounded-xl shadow-xs active:scale-98 transition-all flex items-center justify-center gap-2 cursor-pointer mt-1"
            >
              <HelpCircle className="size-4 text-emerald-400" />
              <span>{t("Open 24/7 Helpline & Support Desk")}</span>
            </button>
          )}
        </div>
      </div>

      <CaptainTutorialCardsModal
        isOpen={isTutorialOpen}
        onClose={() => setIsTutorialOpen(false)}
      />
    </div>
  );
};

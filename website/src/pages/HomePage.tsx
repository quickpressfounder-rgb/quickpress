import React, { useState, useEffect, useRef } from "react";
import { motion, AnimatePresence, useScroll, useSpring, useTransform } from "framer-motion";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { QRCodeSVG } from "qrcode.react";
import {
  ChevronDown,
  Clock,
  ShieldCheck,
  Shirt,
  Star,
  Mail,
  CheckCircle2,
  Navigation,
  Sparkles,
  Tag,
} from "lucide-react";
import { apiUrl } from "@/utils/api";
import { PageType, ModalType, ServiceInfo } from "@/types";
import { IPhone15OrderTracking } from "@/components/IPhone15OrderTracking";
import { IconApple, IconGooglePlay } from "@/components/Icons";
import { handleGetStartedRedirect } from "@/utils/storeRedirect";
import { trackEvent } from "@/utils/analytics";
import { APK_CUSTOMER_DOWNLOAD_URL } from "@/utils/mobileAppRedirect";
import customerLogo from "@/assets/quickpress-customer-logo.jpg";
import partnerLogo from "@/assets/quickpress-partner-blue.png";
import captainLogo from "@/assets/quickpress-captain-logo.jpg";

gsap.registerPlugin(ScrollTrigger);

const CAPABILITY_ITEMS = [
  "15-MIN EXPRESS PICKUP",
  "OTP BAG TAGGING",
  "VETTED LOCAL PARTNERS",
  "24-HOUR STANDARD DELIVERY",
  "CRISP STEAM PRESS",
  "DIGITAL GST INVOICES",
];

const REVIEWS_ROW_1 = [
  {
    name: "Raghavendra Chauhan",
    area: "Verified Household",
    quote: "Booked Wash & Steam Iron at 9 AM — Captain picked up in 15 minutes and returned crisply packed next morning.",
  },
  {
    name: "Priya Maheshwari",
    area: "Verified Customer",
    quote: "Separate OTP bag tagging gave complete peace of mind for silk sarees. Zero mix-ups and exact billing.",
  },
  {
    name: "Ankit Gupta",
    area: "QuickPress Plus Member",
    quote: "QuickPress Plus pays for itself cleanly — free pickup and return delivery on ₹249+ weekly orders.",
  },
  {
    name: "Sneha Varshney",
    area: "Verified Household",
    quote: "On-time pickup slot and crisp ironing for office wear without having to follow up with anyone.",
  },
];

const REVIEWS_ROW_2 = [
  {
    name: "Mohit Dixit",
    area: "Verified Customer",
    quote: "Shoe Spa revived my white sneakers better than expected. Digital invoice came straight inside the app.",
  },
  {
    name: "Pooja Kulshrestha",
    area: "Verified Household",
    quote: "Zero haggling, predictable pricing per kg, and smooth Captain coordination right at our gate.",
  },
  {
    name: "Harshvardhan Tomar",
    area: "Verified Partner Store",
    quote: "Our partner store gets steady orders every morning through QuickPress Partner with automated weekly payouts.",
  },
  {
    name: "Deepak Yadav",
    area: "Captain Fleet Partner",
    quote: "100% ride fare goes directly to us with zero commission cuts. Clear pickup and return route in-app.",
  },
];

const ROADMAP_STEPS = [
  {
    step: "01",
    side: "left" as const,
    tag: "Instant Dispatch",
    shortLabel: "15-Min Pickup",
    title: "Book Pickup in 15 Minutes",
    desc: "Choose Wash & Fold, Steam Iron, or Dry Clean inside the QuickPress app and pick a 15-minute Express pickup or scheduled doorstep window.",
    badge: "Captain Assigned ~2 mins",
    character: "/images/stage-01-pickup.jpg",
    characterAlt: "QuickPress Captain in branded green cap and polo holding pickup bag",
    stages: ["Pick Garment Type", "15-Min Express Slot", "Captain Dispatched"],
    icon: Clock,
  },
  {
    step: "02",
    side: "right" as const,
    tag: "Verified Security",
    shortLabel: "OTP Seal & Tag",
    title: "OTP Bag Seal & Partner Handover",
    desc: "Verify your 4-digit Pickup OTP at your door. Your clothes stay batched in a separately tagged garment bag delivered directly to a vetted local partner.",
    badge: "Zero Mix-Up Tagging",
    character: "/images/stage-02-otp-seal.jpg",
    characterAlt: "QuickPress specialist in branded cap and polo tagging sealed garment bag",
    stages: ["4-Digit Doorstep OTP", "Barcode Bag Tag", "Partner Hub Intake"],
    icon: Tag,
  },
  {
    step: "03",
    side: "left" as const,
    tag: "Crisp Craftsmanship",
    shortLabel: "Steam & Quality Care",
    title: "Care Processing & Steam Press",
    desc: "Neighborhood laundry specialists complete washing, moisture-safe drying, and crisp steam pressing cleanly within 24-hour standard turnaround.",
    badge: "24h Standard Turnaround",
    character: "/images/stage-03-steam-care.jpg",
    characterAlt: "QuickPress garment specialist in branded cap and polo steaming crisp white shirt",
    stages: ["Care-Tag Sorting", "Temp Steam Press", "Clean Hygienic Pack"],
    icon: Sparkles,
  },
  {
    step: "04",
    side: "right" as const,
    tag: "Live GPS Return",
    shortLabel: "GPS Drop & Invoice",
    title: "Track Captain Live & Delivery OTP",
    desc: "Watch your returning Captain on the real-time GPS map, confirm Delivery OTP at your doorstep, and access your transparent digital GST invoice.",
    badge: "Doorstep Handover + Invoice",
    character: "/images/stage-04-delivery.jpg",
    characterAlt: "QuickPress Captain in branded green cap and polo delivering fresh neatly packed shirts",
    stages: ["Live Captain Map", "Delivery OTP Check", "Digital GST Invoice"],
    icon: Navigation,
  },
];

const FAQS = [
  {
    q: "How does QuickPress's 15-Min Express Pickup work?",
    a: "Select Express Pickup inside the Customer App and a nearby Captain arrives at your doorstep within ~15 minutes. Garments are sealed with your Pickup OTP and delivered cleanly in 24 hours.",
  },
  {
    q: "What is QuickPress Verified Partner Care?",
    a: "QuickPress partners exclusively with vetted and verified local laundromats. Each customer order receives separate bag tagging and OTP verification from pickup to hub processing to doorstep return.",
  },
  {
    q: "How does QuickPress Plus free delivery work (0–5 km vs 5–8 km)?",
    a: "QuickPress Plus unlocks ₹0 delivery on ₹249+ orders from local stores within 5 km, and free delivery on ₹399+ orders for extended 5–8 km stores (up to monthly fair-use caps).",
  },
  {
    q: "How does billing & GST invoicing work?",
    a: "Unregistered local shops carry 0% item GST with zero surprise tax, while GST-registered partner shops apply 18% SAC 9997 GST cleanly. Every order generates a transparent digital invoice.",
  },
  {
    q: "How can local laundromats or Captains join QuickPress?",
    a: "Click Partner With Us in the header or download the QuickPress Partner / Captain APKs directly on this page to complete store or rider KYC onboarding.",
  },
];

export function HomePage({
  onOpenModal,
  onShowToast,
}: {
  onNavigate?: (page: PageType) => void;
  onOpenModal: (type: ModalType) => void;
  onSelectService?: (service: ServiceInfo) => void;
  onShowToast: (msg: string) => void;
}) {
  const pageContainerRef = useRef<HTMLDivElement>(null);
  const roadmapRef = useRef<HTMLDivElement>(null);

  const { scrollYProgress: roadmapScroll } = useScroll({
    target: roadmapRef,
    offset: ["start 78%", "end 62%"],
  });
  const smoothRoadProgress = useSpring(roadmapScroll, { stiffness: 120, damping: 24, restDelta: 0.001 });
  const travelingMarkerTop = useTransform(smoothRoadProgress, [0, 1], ["4%", "91%"]);

  const [activeStageIdx, setActiveStageIdx] = useState<number>(0);
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);
  const [emailInput, setEmailInput] = useState("");
  const [isSubmittingEmail, setIsSubmittingEmail] = useState(false);
  const [emailSuccessMsg, setEmailSuccessMsg] = useState("");

  const [plusRules, setPlusRules] = useState({
    mov5km: 249,
    maxBaseKm: 5,
    mov8km: 399,
    maxExtKm: 8,
    eliteCap: 50,
  });

  useEffect(() => {
    const ctx = gsap.context(() => {
      gsap.utils.toArray<HTMLElement>(".pronto-reveal").forEach((el) => {
        gsap.from(el, {
          y: 26,
          opacity: 0,
          duration: 0.6,
          ease: "power3.out",
          scrollTrigger: {
            trigger: el,
            start: "top 86%",
            once: true,
          },
        });
      });
    }, pageContainerRef);
    return () => ctx.revert();
  }, []);

  useEffect(() => {
    let mounted = true;
    fetch(apiUrl("/api/finance-engine/rules"))
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        const deliv = data?.rules?.delivery;
        if (!mounted || !deliv) return;
        setPlusRules({
          mov5km: Number(deliv.plusFreeDeliveryMinOrder || 249),
          maxBaseKm: Number(deliv.plusFreeDeliveryBaseMaxKm || 5),
          mov8km: Number(deliv.plusFreeDelivery8KmMinOrder || 399),
          maxExtKm: Number(deliv.plusFreeDeliveryMaxKm || 8),
          eliteCap: Number(deliv.eliteMonthlyFreeDeliveryCap || 50),
        });
      })
      .catch(() => {});

    return () => {
      mounted = false;
    };
  }, []);

  const handleSendAppLinks = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = emailInput.trim().toLowerCase();
    if (!clean || !clean.includes("@")) {
      onShowToast("Please enter a valid email address.");
      return;
    }
    setIsSubmittingEmail(true);
    try {
      await fetch(apiUrl("/api/public/send-app-link"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: clean, apps: ["customer", "partner", "rider"] }),
      });
    } catch {}
    setEmailSuccessMsg(`Download links sent to ${clean}`);
    onShowToast(`App download links sent to ${clean}.`);
    setIsSubmittingEmail(false);
  };

  return (
    <div ref={pageContainerRef} className="bg-white text-[#0C0C0C]">
      {/* ═══════════════════════════════════════════════════════════════════════
          1. PRONTO HERO BANNER (Cutout Branded QuickPress Cap + Polo Character)
      ═══════════════════════════════════════════════════════════════════════ */}
      <section className="pt-10 pb-0 sm:pt-14 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <div className="lg:col-span-7 space-y-6 text-left pb-10 lg:pb-16">
              <motion.h1
                initial={{ opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
                className="text-4xl sm:text-6xl lg:text-[64px] font-bold tracking-[-0.04em] leading-[1.06] text-[#0C0C0C]"
              >
                Trusted laundry care{" "}
                <span className="text-[#05AC5F]">in minutes!</span>
              </motion.h1>

              <motion.p
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.45, delay: 0.08 }}
                className="text-base sm:text-lg text-[#333333] max-w-xl leading-relaxed"
              >
                15-minute express doorstep pickup, separate bag tagging at vetted local laundromat partners, and crisp 24-hour standard delivery.
              </motion.p>

              {/* App Store & Direct Android APK Buttons + Rating */}
              <div className="flex flex-wrap items-center gap-4 pt-2">
                <a
                  href={APK_CUSTOMER_DOWNLOAD_URL}
                  download
                  className="inline-flex items-center gap-3 px-4 py-2.5 rounded-xl bg-white border border-[#DDE5ED] hover:border-[#05AC5F] text-[#0C0C0C] transition-colors"
                >
                  <IconGooglePlay className="w-6 h-6 text-[#05AC5F]" />
                  <div className="text-left leading-tight">
                    <span className="text-[10px] font-medium uppercase tracking-wider text-[#666666] block">
                      GET ANDROID APK
                    </span>
                    <span className="text-sm font-bold block">Customer App</span>
                  </div>
                </a>

                <button
                  type="button"
                  onClick={() => handleGetStartedRedirect()}
                  className="inline-flex items-center gap-3 px-4 py-2.5 rounded-xl bg-white border border-[#DDE5ED] hover:border-[#05AC5F] text-[#0C0C0C] transition-colors cursor-pointer"
                >
                  <IconApple className="w-6 h-6 text-[#0C0C0C]" />
                  <div className="text-left leading-tight">
                    <span className="text-[10px] font-medium uppercase tracking-wider text-[#666666] block">
                      Download on
                    </span>
                    <span className="text-sm font-bold block">App Store</span>
                  </div>
                </button>

                <div className="flex items-center gap-1.5 pl-1">
                  <div className="flex items-center gap-0.5 text-[#05AC5F]">
                    {[1, 2, 3, 4, 5].map((i) => (
                      <Star key={i} className="w-4 h-4 fill-[#05AC5F] text-[#05AC5F]" />
                    ))}
                  </div>
                  <span className="text-xs font-semibold text-[#0C0C0C]">4.9</span>
                  <span className="text-xs text-[#666666]">Rated Local Service</span>
                </div>
              </div>

              <div>
                <button
                  type="button"
                  onClick={() => document.getElementById("why-us")?.scrollIntoView({ behavior: "smooth" })}
                  className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#666666] hover:text-[#0C0C0C] transition-colors cursor-pointer pt-2"
                >
                  <span>Scroll down to explore</span>
                  <ChevronDown className="w-4 h-4 animate-bounce text-[#05AC5F]" />
                </button>
              </div>
            </div>

            {/* Right Column: Pronto-Style Branded Cutout Character (Cap + Chest Wordmark) */}
            <motion.div
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, delay: 0.12, ease: [0.22, 1, 0.36, 1] }}
              className="lg:col-span-5 flex justify-center lg:justify-end self-end"
            >
              <img
                src="/images/hero-pro-namaste.jpg"
                alt="QuickPress Captain in branded uniform cap and shirt"
                className="w-full max-w-[380px] sm:max-w-[430px] h-auto object-contain mix-blend-multiply select-none pointer-events-none"
              />
            </motion.div>
          </div>
        </div>
      </section>

      {/* ═══════════════════════════════════════════════════════════════════════
          2. PRONTO CAPABILITIES TICKER STRIP
      ═══════════════════════════════════════════════════════════════════════ */}
      <div className="py-5 bg-white border-y border-[#DDE5ED] overflow-hidden pronto-marquee-wrap pronto-marquee-fade">
        <div className="pronto-marquee-strip gap-12 items-center">
          {[...CAPABILITY_ITEMS, ...CAPABILITY_ITEMS].map((item, idx) => (
            <span
              key={`cap-${idx}`}
              className="text-xs sm:text-sm font-semibold tracking-[0.18em] uppercase text-[#666666] whitespace-nowrap"
            >
              {item}
            </span>
          ))}
        </div>
      </div>

      {/* ═══════════════════════════════════════════════════════════════════════
          3. WHY US? + THE 3 ORIGINAL ANIMATED APP SQUIRCLE CARDS
      ═══════════════════════════════════════════════════════════════════════ */}
      <section id="why-us" className="py-20 sm:py-24 bg-[#F9FAFC] border-b border-[#DDE5ED]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-3xl mb-12 pronto-reveal">
            <span className="text-xs font-bold tracking-[0.2em] uppercase text-[#048A4C] block mb-2">
              WHY US?
            </span>
            <h2 className="text-3xl sm:text-5xl lg:text-[56px] font-bold tracking-[-0.04em] leading-[1.08] text-[#0C0C0C]">
              No more planning around your laundry.
            </h2>
            <p className="text-base text-[#333333] mt-3">
              One connected network across our Customer, Partner, and Captain apps — with 15-minute pickups, OTP bag tagging, and transparent payouts.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-8 sm:gap-10">
            {/* Card 1: quickpress (Customer App) */}
            <div
              onClick={() => handleGetStartedRedirect()}
              className="rounded-[40px] p-8 sm:p-10 flex flex-col items-center text-center justify-between min-h-[440px] border border-amber-200/80 bg-gradient-to-b from-[#FEFCE8]/90 via-[#FFFDF5] to-white shadow-sm hover:shadow-xl hover:-translate-y-3 transition-all duration-500 cursor-pointer group relative overflow-hidden pronto-reveal"
            >
              <div className="w-36 h-36 sm:w-44 sm:h-44 rounded-[36px] bg-[#FFCA28] shadow-md flex items-center justify-center p-3 mb-7 group-hover:scale-108 transition-transform duration-500 overflow-hidden">
                <img
                  src={customerLogo}
                  alt="QuickPress Customer App"
                  className="w-full h-full object-contain rounded-2xl"
                />
              </div>

              <div className="space-y-3 mb-5">
                <h3 className="text-3xl sm:text-4xl font-black text-[#0C0C0C] tracking-tight lowercase">
                  quickpress
                </h3>
                <p className="text-sm sm:text-base text-[#4B5563] leading-relaxed max-w-xs mx-auto">
                  Get the app now to schedule 15-minute doorstep laundry, dry cleaning &amp; shoe care!
                </p>
              </div>

              <div className="text-sm sm:text-base font-black text-[#048A4C] flex items-center gap-1.5 group-hover:gap-3 transition-all mt-2">
                <span>Check it out</span>
                <span className="text-xs">▶</span>
              </div>
            </div>

            {/* Card 2: partner hub (Partner App) */}
            <div
              onClick={() => onOpenModal("partner")}
              className="rounded-[40px] p-8 sm:p-10 flex flex-col items-center text-center justify-between min-h-[440px] border border-blue-200/80 bg-gradient-to-b from-[#EFF6FF]/90 via-[#F8FAFC] to-white shadow-sm hover:shadow-xl hover:-translate-y-3 transition-all duration-500 cursor-pointer group relative overflow-hidden pronto-reveal"
            >
              <div className="w-36 h-36 sm:w-44 sm:h-44 rounded-[36px] bg-[#1D4ED8] shadow-md flex items-center justify-center p-3 mb-7 group-hover:scale-108 transition-transform duration-500 overflow-hidden">
                <img
                  src={partnerLogo}
                  alt="QuickPress Partner Hub"
                  className="w-full h-full object-contain rounded-2xl"
                />
              </div>

              <div className="space-y-3 mb-5">
                <h3 className="text-3xl sm:text-4xl font-black text-[#0C0C0C] tracking-tight lowercase">
                  partner hub
                </h3>
                <p className="text-sm sm:text-base text-[#4B5563] leading-relaxed max-w-xs mx-auto">
                  Cloud order intake, service rate cards &amp; automated weekly GST bank settlements for laundromats.
                </p>
              </div>

              <div className="text-sm sm:text-base font-black text-[#1D4ED8] flex items-center gap-1.5 group-hover:gap-3 transition-all mt-2">
                <span>Check it out</span>
                <span className="text-xs">▶</span>
              </div>
            </div>

            {/* Card 3: captain fleet (Delivery Rider App) */}
            <div
              onClick={() => {
                trackEvent("download_app_click", { app_type: "captain", source: "home_why_us_card" });
                const a = document.createElement("a");
                a.href = "/apks/QuickPress-Captain.apk";
                a.download = "QuickPress-Captain.apk";
                a.click();
              }}
              className="rounded-[40px] p-8 sm:p-10 flex flex-col items-center text-center justify-between min-h-[440px] border border-[#DDE5ED] hover:border-[#05AC5F] bg-white shadow-sm hover:shadow-xl hover:-translate-y-3 transition-all duration-500 cursor-pointer group relative overflow-hidden pronto-reveal"
            >
              <div className="w-36 h-36 sm:w-44 sm:h-44 rounded-[36px] bg-white shadow-sm flex items-center justify-center p-3 mb-7 group-hover:scale-108 transition-transform duration-500 overflow-hidden border border-[#DDE5ED]">
                <img
                  src={captainLogo}
                  alt="QuickPress Captain Fleet"
                  className="w-full h-full object-contain rounded-2xl"
                />
              </div>

              <div className="space-y-3 mb-5">
                <h3 className="text-3xl sm:text-4xl font-black text-[#0C0C0C] tracking-tight lowercase">
                  captain fleet
                </h3>
                <p className="text-sm sm:text-base text-[#4B5563] leading-relaxed max-w-xs mx-auto">
                  Keep 100% of every round-trip fare &amp; tips (0% commission) with OTP handover verification.
                </p>
              </div>

              <div className="text-sm sm:text-base font-black text-[#0C0C0C] flex items-center gap-1.5 group-hover:gap-3 transition-all mt-2">
                <span>Check it out</span>
                <span className="text-xs">▶</span>
              </div>
            </div>
          </div>

          <div className="mt-10 grid grid-cols-1 md:grid-cols-3 rounded-3xl bg-white border border-[#DDE5ED] divide-y md:divide-y-0 md:divide-x divide-[#DDE5ED] pronto-reveal">
            {[
              { icon: Clock, value: "15 Mins", label: "Express Doorstep Pickup Window" },
              { icon: Shirt, value: "24 Hrs", label: "Standard Local Partner Delivery" },
              { icon: ShieldCheck, value: "100%", label: "OTP Bag Tagging & Live GPS" },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.label} className="px-6 py-6 flex items-center gap-4">
                  <div className="w-11 h-11 rounded-2xl bg-[#F4FBF7] border border-[#CDE7D8] flex items-center justify-center shrink-0">
                    <Icon className="w-5 h-5 text-[#048A4C]" />
                  </div>
                  <div>
                    <div className="text-2xl font-bold text-[#0C0C0C]">{item.value}</div>
                    <div className="text-xs font-medium text-[#666666]">{item.label}</div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* ═══════════════════════════════════════════════════════════════════════
          4. UPGRADED IPHONE 15 PRO MAX SHOWCASE (Zero Floating Badges Around Phone)
      ═══════════════════════════════════════════════════════════════════════ */}
      <section
        id="app-showcase"
        className="py-20 sm:py-28 bg-gradient-to-b from-[#F4FBF7] via-white to-[#F9FAFC] border-b border-[#DDE5ED] overflow-hidden"
      >
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
          <div className="max-w-3xl mx-auto mb-12 sm:mb-14 pronto-reveal">
            <h2 className="text-4xl sm:text-5xl lg:text-6xl font-bold text-[#0C0C0C] tracking-tight leading-tight mb-4">
              What&apos;s waiting for you <br />
              <span className="text-[#05AC5F]">on the app?</span>
            </h2>
            <p className="text-sm sm:text-lg text-[#4B5563] max-w-xl mx-auto leading-relaxed">
              Interactive GPS tracking, timeline milestones, and live garment itemization inside one ultra-fast app.
            </p>
          </div>

          {/* Standalone Centered Animated iPhone 15 Pro Max (No Floating Clutter Badges) */}
          <div className="flex justify-center">
            <IPhone15OrderTracking
              onOpenBooking={() => handleGetStartedRedirect()}
              onShowToast={onShowToast}
            />
          </div>
        </div>
      </section>

      {/* ═══════════════════════════════════════════════════════════════════════
          5. HOW IT WORKS — ANIMATED ZIG-ZAG ROADMAP WITH BRANDED CHARACTERS
      ═══════════════════════════════════════════════════════════════════════ */}
      <section
        id="how-it-works"
        ref={roadmapRef}
        className="py-20 sm:py-28 bg-[#F4F7F9] border-b border-[#DDE5ED] relative overflow-hidden"
      >
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto mb-10 sm:mb-14 pronto-reveal">
            <span className="text-xs font-bold tracking-[0.2em] uppercase text-[#048A4C] block mb-2">
              HOW IT WORKS
            </span>
            <h2 className="text-3xl sm:text-5xl font-bold tracking-[-0.04em] text-[#0C0C0C]">
              Simple steps to fresh clothes.
            </h2>
            <p className="text-sm sm:text-base text-[#333333] mt-3">
              Every stage handled by uniform-verified QuickPress teams from 15-minute pickup to doorstep drop.
            </p>
          </div>

          {/* Interactive Stage Selector Pill Track */}
          <div className="flex flex-wrap items-center justify-center gap-2.5 mb-14 sm:mb-16">
            {ROADMAP_STEPS.map((st, idx) => {
              const isSelected = activeStageIdx === idx;
              return (
                <button
                  key={st.step}
                  type="button"
                  onClick={() => {
                    setActiveStageIdx(idx);
                    document.getElementById(`roadmap-step-${st.step}`)?.scrollIntoView({
                      behavior: "smooth",
                      block: "center",
                    });
                  }}
                  className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-bold border transition-all cursor-pointer ${
                    isSelected
                      ? "bg-[#05AC5F] border-[#05AC5F] text-white shadow-xs"
                      : "bg-white border-[#DDE5ED] text-[#0C0C0C] hover:border-[#05AC5F]"
                  }`}
                >
                  <span
                    className={`w-5 h-5 rounded-full text-[10px] font-extrabold flex items-center justify-center ${
                      isSelected ? "bg-white text-[#048A4C]" : "bg-[#E8F5EE] text-[#048A4C]"
                    }`}
                  >
                    {st.step}
                  </span>
                  <span>{st.shortLabel}</span>
                </button>
              );
            })}
          </div>

          {/* Zig-Zag Winding Highway + Opposite Character Showcase */}
          <div className="relative">
            {/* Desktop Winding Zig-Zag SVG Highway Down Center */}
            <div className="hidden lg:block absolute left-1/2 -translate-x-1/2 top-4 bottom-4 w-56 pointer-events-none">
              <svg
                viewBox="0 0 220 1280"
                fill="none"
                preserveAspectRatio="none"
                className="w-full h-full"
                aria-hidden="true"
              >
                <path
                  d="M 110 20 C 30 170, 30 300, 110 380 C 190 460, 190 620, 110 720 C 30 820, 30 980, 110 1080 C 160 1140, 160 1210, 110 1260"
                  stroke="#DDE5ED"
                  strokeWidth="28"
                  strokeLinecap="round"
                />
                <motion.path
                  d="M 110 20 C 30 170, 30 300, 110 380 C 190 460, 190 620, 110 720 C 30 820, 30 980, 110 1080 C 160 1140, 160 1210, 110 1260"
                  stroke="#05AC5F"
                  strokeWidth="12"
                  strokeLinecap="round"
                  style={{ pathLength: smoothRoadProgress }}
                />
                <path
                  d="M 110 20 C 30 170, 30 300, 110 380 C 190 460, 190 620, 110 720 C 30 820, 30 980, 110 1080 C 160 1140, 160 1210, 110 1260"
                  stroke="#FFFFFF"
                  strokeWidth="2.5"
                  strokeDasharray="10 12"
                  strokeLinecap="round"
                  className="roadmap-dash-flow"
                />
              </svg>

              {/* Animated Traveling Highway Indicator Pin */}
              <motion.div
                style={{ top: travelingMarkerTop }}
                className="absolute left-1/2 -translate-x-1/2 w-9 h-9 rounded-full bg-[#05AC5F] text-white border-4 border-white shadow-lg flex items-center justify-center"
              >
                <Navigation className="w-3.5 h-3.5" />
              </motion.div>
            </div>

            {/* Mobile Vertical Road Line */}
            <div className="lg:hidden absolute left-6 top-6 bottom-6 w-1 bg-[#DDE5ED] rounded-full overflow-hidden">
              <motion.div
                className="w-full bg-[#05AC5F] origin-top h-full"
                style={{ scaleY: smoothRoadProgress }}
              />
            </div>

            {/* 4 Zig-Zag Nodes Paired With Branded Characters */}
            <div className="space-y-12 lg:space-y-16 relative z-10">
              {ROADMAP_STEPS.map((node, index) => {
                const Icon = node.icon;
                const isLeft = node.side === "left";
                const isActive = activeStageIdx === index;

                const cardContent = (
                  <div
                    onMouseEnter={() => setActiveStageIdx(index)}
                    className={`rounded-3xl bg-white border p-6 sm:p-7 shadow-xs transition-all duration-300 hover:-translate-y-1 text-left ${
                      isActive ? "border-[#05AC5F] ring-2 ring-[#05AC5F]/15" : "border-[#DDE5ED] hover:border-[#05AC5F]"
                    }`}
                  >
                    {/* Mobile Cutout Character Header */}
                    <div className="lg:hidden mb-5 rounded-2xl bg-[#F9FAFC] border border-[#DDE5ED] p-3 flex justify-center">
                      <img
                        src={node.character}
                        alt={node.characterAlt}
                        className="w-40 h-40 object-contain mix-blend-multiply"
                      />
                    </div>

                    <div className="flex items-center justify-between mb-4">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-[#048A4C] bg-[#E8F5EE] px-3 py-1 rounded-full">
                        STAGE {node.step} • {node.tag}
                      </span>
                      <div className="w-10 h-10 rounded-2xl bg-[#F4FBF7] border border-[#CDE7D8] text-[#048A4C] flex items-center justify-center">
                        <Icon className="w-5 h-5" />
                      </div>
                    </div>

                    <h3 className="font-accent text-xl sm:text-2xl font-bold text-[#0C0C0C]">{node.title}</h3>
                    <p className="text-sm text-[#4B5563] mt-2 leading-relaxed">{node.desc}</p>

                    {/* Micro Sub-Stage Checkpoints */}
                    <div className="mt-4 pt-4 border-t border-[#F4F7F9] grid grid-cols-3 gap-2">
                      {node.stages.map((sub, sIdx) => (
                        <div
                          key={sub}
                          className="rounded-xl bg-[#F9FAFC] border border-[#DDE5ED] px-2.5 py-2 text-center"
                        >
                          <span className="text-[10px] font-extrabold text-[#048A4C] block">0{sIdx + 1}</span>
                          <span className="text-[11px] font-semibold text-[#0C0C0C] leading-tight block mt-0.5">
                            {sub}
                          </span>
                        </div>
                      ))}
                    </div>

                    <div className="mt-4 text-xs font-semibold text-[#048A4C] flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>{node.badge}</span>
                    </div>
                  </div>
                );

                const characterShowcase = (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.92 }}
                    whileInView={{ opacity: 1, scale: 1 }}
                    viewport={{ once: true, amount: 0.3 }}
                    transition={{ duration: 0.5, delay: 0.08 }}
                    onMouseEnter={() => setActiveStageIdx(index)}
                    className={`hidden lg:flex rounded-3xl bg-white border p-5 flex-col items-center justify-center transition-all duration-300 group cursor-pointer ${
                      isActive ? "border-[#05AC5F] shadow-md" : "border-[#DDE5ED] hover:border-[#05AC5F]"
                    }`}
                  >
                    <div className="w-full flex items-center justify-between text-[11px] font-bold text-[#048A4C] mb-1">
                      <span className="px-2.5 py-0.5 rounded-full bg-[#E8F5EE]">STAGE {node.step} TEAM</span>
                      <span className="text-[#666666] font-medium">{node.shortLabel}</span>
                    </div>
                    <img
                      src={node.character}
                      alt={node.characterAlt}
                      className="w-56 h-56 object-contain mix-blend-multiply group-hover:scale-105 transition-transform duration-500 select-none"
                    />
                  </motion.div>
                );

                return (
                  <motion.div
                    id={`roadmap-step-${node.step}`}
                    key={node.step}
                    initial={{ opacity: 0, y: 24 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true, amount: 0.25 }}
                    onViewportEnter={() => setActiveStageIdx(index)}
                    transition={{ duration: 0.5, delay: index * 0.06, ease: [0.22, 1, 0.36, 1] }}
                    className="relative flex items-center lg:grid lg:grid-cols-12 lg:gap-8 pl-16 lg:pl-0"
                  >
                    {/* Mobile Pin */}
                    <div
                      className={`lg:hidden absolute left-2 top-6 w-9 h-9 rounded-full font-bold text-xs flex items-center justify-center border-4 border-[#F4F7F9] shadow-xs transition-colors ${
                        isActive ? "bg-[#05AC5F] text-white" : "bg-white text-[#0C0C0C] border-[#05AC5F]"
                      }`}
                    >
                      {node.step}
                    </div>

                    {/* Left Side (Card on Left steps, Branded Character on Right steps) */}
                    <div className="lg:col-span-5 lg:order-1 w-full">
                      {isLeft ? cardContent : characterShowcase}
                    </div>

                    {/* Center Desktop Milestone Node */}
                    <div className="hidden lg:flex lg:col-span-2 lg:order-2 justify-center items-center">
                      <motion.button
                        type="button"
                        onClick={() => setActiveStageIdx(index)}
                        whileHover={{ scale: 1.1 }}
                        className={`w-14 h-14 rounded-full font-extrabold text-sm flex items-center justify-center shadow-md border-4 transition-colors cursor-pointer ${
                          isActive
                            ? "bg-[#05AC5F] border-white text-white"
                            : "bg-white border-[#05AC5F] text-[#0C0C0C]"
                        }`}
                      >
                        {node.step}
                      </motion.button>
                    </div>

                    {/* Right Side (Branded Character on Left steps, Card on Right steps) */}
                    <div className="lg:col-span-5 lg:order-3 w-full">
                      {isLeft ? characterShowcase : cardContent}
                    </div>
                  </motion.div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* ═══════════════════════════════════════════════════════════════════════
          6. PRONTO DUAL-ROW COUNTER-SCROLLING TESTIMONIAL MARQUEE
      ═══════════════════════════════════════════════════════════════════════ */}
      <section className="py-20 bg-white overflow-hidden">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mb-12 text-center">
          <span className="text-xs font-bold tracking-[0.2em] uppercase text-[#048A4C] block mb-2">
            OUR TESTIMONIALS
          </span>
          <h2 className="text-3xl sm:text-5xl font-bold tracking-[-0.04em] text-[#0C0C0C]">
            Loved by Indian homes.
          </h2>
        </div>

        <div className="pronto-marquee-wrap pronto-marquee-fade space-y-5">
          <div className="pronto-marquee-left gap-5">
            {[...REVIEWS_ROW_1, ...REVIEWS_ROW_1].map((r, idx) => (
              <div key={`t1-${idx}`} className="w-[330px] sm:w-[370px] shrink-0 rounded-3xl bg-white border border-[#DDE5ED] p-6">
                <div className="flex items-center gap-1 mb-3 text-[#05AC5F]">
                  {[1, 2, 3, 4, 5].map((s) => (
                    <Star key={s} className="w-3.5 h-3.5 fill-[#05AC5F]" />
                  ))}
                </div>
                <p className="text-sm text-[#333333] leading-relaxed">&ldquo;{r.quote}&rdquo;</p>
                <div className="mt-4 pt-3 border-t border-[#DDE5ED] flex items-center gap-3">
                  <div className="w-9 h-9 rounded-full bg-[#E8F5EE] text-[#048A4C] font-bold text-xs flex items-center justify-center">
                    {r.name[0]}
                  </div>
                  <div>
                    <p className="text-xs font-bold text-[#0C0C0C]">{r.name}</p>
                    <p className="text-[11px] text-[#666666]">{r.area}</p>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="pronto-marquee-right gap-5">
            {[...REVIEWS_ROW_2, ...REVIEWS_ROW_2].map((r, idx) => (
              <div key={`t2-${idx}`} className="w-[330px] sm:w-[370px] shrink-0 rounded-3xl bg-white border border-[#DDE5ED] p-6">
                <div className="flex items-center gap-1 mb-3 text-[#05AC5F]">
                  {[1, 2, 3, 4, 5].map((s) => (
                    <Star key={s} className="w-3.5 h-3.5 fill-[#05AC5F]" />
                  ))}
                </div>
                <p className="text-sm text-[#333333] leading-relaxed">&ldquo;{r.quote}&rdquo;</p>
                <div className="mt-4 pt-3 border-t border-[#DDE5ED] flex items-center gap-3">
                  <div className="w-9 h-9 rounded-full bg-[#E8F5EE] text-[#048A4C] font-bold text-xs flex items-center justify-center">
                    {r.name[0]}
                  </div>
                  <div>
                    <p className="text-xs font-bold text-[#0C0C0C]">{r.name}</p>
                    <p className="text-[11px] text-[#666666]">{r.area}</p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ═══════════════════════════════════════════════════════════════════════
          7. QUICKPRESS PLUS LIGHT BENEFITS BAR + ACCORDION FAQS
      ═══════════════════════════════════════════════════════════════════════ */}
      <section className="py-16 bg-[#F9FAFC] border-t border-[#DDE5ED]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="pronto-reveal rounded-3xl bg-[#FFFDF7] border border-[#E5C787] p-7 sm:p-10">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
              <div className="lg:col-span-5">
                <span className="text-xs font-bold tracking-[0.2em] uppercase text-[#9A6B16] block mb-2">
                  QUICKPRESS PLUS
                </span>
                <h2 className="text-2xl sm:text-4xl font-bold tracking-tight text-[#0C0C0C]">
                  Save on every weekly pickup
                </h2>
                <p className="text-sm text-[#333333] mt-2">
                  Distance-aware free delivery benefits built right into your Customer App cart.
                </p>
              </div>
              <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="p-5 rounded-2xl bg-white border border-[#E5C787]">
                  <p className="text-xs font-bold uppercase text-[#9A6B16]">Within {plusRules.maxBaseKm} km Stores</p>
                  <p className="text-2xl font-bold text-[#0C0C0C] mt-1">₹0 Delivery @ ₹{plusRules.mov5km}+</p>
                </div>
                <div className="p-5 rounded-2xl bg-white border border-[#E5C787]">
                  <p className="text-xs font-bold uppercase text-[#9A6B16]">
                    {plusRules.maxBaseKm}–{plusRules.maxExtKm} km Extended
                  </p>
                  <p className="text-2xl font-bold text-[#0C0C0C] mt-1">
                    Free @ ₹{plusRules.mov8km}+ · Elite {plusRules.eliteCap}/mo
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section id="faqs" className="py-20 bg-white">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
          <h2 className="text-3xl sm:text-5xl font-bold tracking-[-0.04em] text-[#0C0C0C] text-center mb-12">
            Frequently Asked Questions
          </h2>

          <div className="space-y-3">
            {FAQS.map((faq, idx) => {
              const isOpen = openFaqIdx === idx;
              return (
                <div
                  key={faq.q}
                  className={`rounded-2xl border transition-colors ${
                    isOpen ? "border-[#05AC5F] bg-[#F9FAFC]" : "border-[#DDE5ED] bg-white"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                    className="w-full px-6 py-4 flex items-center justify-between gap-4 text-left cursor-pointer"
                  >
                    <span className="text-sm sm:text-base font-bold text-[#0C0C0C]">{faq.q}</span>
                    <ChevronDown
                      className={`w-5 h-5 text-[#666666] shrink-0 transition-transform duration-200 ${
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
                        transition={{ duration: 0.22 }}
                        className="overflow-hidden"
                      >
                        <p className="px-6 pb-5 text-sm text-[#333333] leading-relaxed">{faq.a}</p>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* ═══════════════════════════════════════════════════════════════════════
          8. UPGRADED PRONTO MINT CTA CARD + 3-PHONE FANNED ANIMATED STACK
      ═══════════════════════════════════════════════════════════════════════ */}
      <section className="py-16 px-4 sm:px-6 lg:px-8 bg-white overflow-hidden">
        <div
          className="max-w-6xl mx-auto rounded-[32px] p-8 sm:p-12 lg:p-16 border border-[#BFE3CE]"
          style={{ background: "linear-gradient(135deg, #E8F5EE 0%, #C5E5D2 100%)" }}
        >
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
            <div className="lg:col-span-6 space-y-5 text-left">
              <span className="text-xs font-bold tracking-[0.2em] uppercase text-[#048A4C] block">
                GET THE QUICKPRESS APP
              </span>
              <h2 className="text-3xl sm:text-5xl font-bold tracking-[-0.04em] text-[#0C0C0C] leading-[1.06]">
                Fresh clothes in minutes.{" "}
                <span className="text-[#048A4C]">Right across India.</span>
              </h2>
              <p className="text-sm sm:text-base text-[#1C1C1C] max-w-lg leading-relaxed">
                Schedule 15-minute doorstep pickups, follow your Captain live on the map, and unlock QuickPress Plus zero-delivery savings every week.
              </p>

              <form onSubmit={handleSendAppLinks} className="flex flex-col sm:flex-row gap-2.5 max-w-md pt-1">
                <div className="relative flex-1">
                  <Mail className="w-4 h-4 text-[#666666] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    value={emailInput}
                    onChange={(e) => setEmailInput(e.target.value)}
                    placeholder="Enter email for instant app link"
                    className="w-full pl-10 pr-3 py-3 rounded-xl bg-white border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={isSubmittingEmail}
                  className="px-5 py-3 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer shrink-0"
                >
                  {isSubmittingEmail ? "Sending..." : "Send App Link"}
                </button>
              </form>
              {emailSuccessMsg && (
                <p className="text-xs font-semibold text-[#048A4C] flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" />
                  {emailSuccessMsg}
                </p>
              )}

              <div className="flex flex-wrap gap-3 pt-1">
                <a
                  href={APK_CUSTOMER_DOWNLOAD_URL}
                  download
                  className="inline-flex items-center gap-2.5 px-4 py-2.5 rounded-xl bg-white border border-[#DDE5ED] hover:border-[#05AC5F] text-[#0C0C0C] transition-colors shadow-2xs"
                >
                  <IconGooglePlay className="w-5 h-5 text-[#05AC5F]" />
                  <div className="leading-tight">
                    <span className="text-[9px] uppercase tracking-wider text-[#666666] block">Android APK</span>
                    <span className="text-xs font-bold block">Direct Download</span>
                  </div>
                </a>
                <button
                  type="button"
                  onClick={() => handleGetStartedRedirect()}
                  className="inline-flex items-center gap-2.5 px-4 py-2.5 rounded-xl bg-white border border-[#DDE5ED] hover:border-[#05AC5F] text-[#0C0C0C] transition-colors cursor-pointer shadow-2xs"
                >
                  <IconApple className="w-5 h-5 text-[#0C0C0C]" />
                  <div className="leading-tight text-left">
                    <span className="text-[9px] uppercase tracking-wider text-[#666666] block">iOS App Store</span>
                    <span className="text-xs font-bold block">Launch QuickPress</span>
                  </div>
                </button>
              </div>
            </div>

            {/* Pronto-Style 3-Phone Animated Fan Showcase */}
            <div className="lg:col-span-6 relative h-[350px] sm:h-[380px] flex items-center justify-center group">
              {/* Left Tilted Screen */}
              <motion.div
                initial={{ opacity: 0, x: 20, rotate: 0 }}
                whileInView={{ opacity: 1, x: -72, rotate: -9 }}
                viewport={{ once: true, amount: 0.3 }}
                transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
                className="hidden sm:flex w-48 h-72 rounded-[28px] p-2.5 bg-white border border-[#CDE7D8] shadow-lg flex-col justify-between absolute z-10 group-hover:-translate-x-3 transition-transform duration-300"
              >
                <div className="rounded-[20px] bg-[#F9FAFC] border border-[#DDE5ED] h-full p-4 flex flex-col justify-between text-left">
                  <div>
                    <span className="text-[10px] font-bold uppercase text-[#048A4C]">15-Min Pickup</span>
                    <p className="text-sm font-bold text-[#0C0C0C] mt-1">Captain Dispatched</p>
                    <p className="text-[11px] text-[#666666] mt-1">Arrival in 11 mins</p>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#E8F5EE] border border-[#CDE7D8] text-[11px] font-semibold text-[#048A4C]">
                    Pickup OTP · 4829
                  </div>
                </div>
              </motion.div>

              {/* Center Hero QR Phone */}
              <motion.div
                initial={{ opacity: 0, y: 24, scale: 0.95 }}
                whileInView={{ opacity: 1, y: 0, scale: 1 }}
                viewport={{ once: true, amount: 0.3 }}
                transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
                className="w-60 sm:w-64 rounded-[36px] p-3 bg-white border border-[#BFE3CE] shadow-2xl relative z-20"
              >
                <div className="rounded-[26px] bg-[#F9FAFC] border border-[#DDE5ED] p-6 flex flex-col items-center text-center">
                  <div className="w-14 h-2 bg-[#DDE5ED] rounded-full mb-4" />
                  <p className="text-xs font-bold text-[#0C0C0C] mb-4">Scan QR to download app</p>
                  <div className="p-3 rounded-2xl bg-white border border-[#DDE5ED]">
                    <QRCodeSVG value="https://withquickpress.com" size={140} fgColor="#0C0C0C" bgColor="#FFFFFF" />
                  </div>
                  <p className="text-[11px] font-semibold text-[#048A4C] mt-3">withquickpress.com</p>
                </div>
              </motion.div>

              {/* Right Tilted Screen */}
              <motion.div
                initial={{ opacity: 0, x: -20, rotate: 0 }}
                whileInView={{ opacity: 1, x: 72, rotate: 9 }}
                viewport={{ once: true, amount: 0.3 }}
                transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
                className="hidden sm:flex w-48 h-72 rounded-[28px] p-2.5 bg-white border border-[#CDE7D8] shadow-lg flex-col justify-between absolute z-10 group-hover:translate-x-3 transition-transform duration-300"
              >
                <div className="rounded-[20px] bg-[#FFFDF7] border border-[#E5C787] h-full p-4 flex flex-col justify-between text-left">
                  <div>
                    <span className="text-[10px] font-bold uppercase text-[#9A6B16]">QuickPress Plus</span>
                    <p className="text-sm font-bold text-[#0C0C0C] mt-1">₹0 Delivery Fee</p>
                    <p className="text-[11px] text-[#666666] mt-1">Free @ ₹{plusRules.mov5km}+ up to {plusRules.maxBaseKm} km</p>
                  </div>
                  <div className="p-2.5 rounded-xl bg-white border border-[#E5C787] text-[11px] font-semibold text-[#0C0C0C]">
                    24h Standard Return
                  </div>
                </div>
              </motion.div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

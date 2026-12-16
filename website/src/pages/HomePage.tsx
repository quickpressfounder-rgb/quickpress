import React, { useState, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useAutoAnimate } from "@formkit/auto-animate/react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { QRCodeSVG } from "qrcode.react";
import {
  ChevronDown,
  Search,
  ArrowRight,
  Clock,
  ShieldCheck,
  Shirt,
  Star,
  Mail,
  CheckCircle2,
  Receipt,
  Navigation,
  Sparkles,
  Tag,
  Footprints,
  Zap,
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

const DEFAULT_SERVICES: (ServiceInfo & { image: string })[] = [
  {
    id: "wash-fold",
    title: "Wash & Fold",
    category: "Daily Care",
    image: "/images/services/wash-fold.jpg",
    tagline: "Everyday garments washed, tumbled dry & neatly folded with separate bag tagging.",
    desc: "OTP-verified pickup, separate bag tagging at vetted local laundromats, and 24-hour doorstep return.",
    price: "From ₹69 / kg",
    turnaround: "24 Hours",
    features: [
      "Separate bag tagging for zero mix-up",
      "Vetted local laundromat partner care",
      "OTP-verified pickup & return",
      "Transparent digital GST invoice",
    ],
    accentColor: "#05AC5F",
    bgLight: "#F4FBF7",
  },
  {
    id: "wash-iron",
    title: "Wash & Steam Iron",
    category: "Office Wear",
    image: "/images/services/premium-laundry.jpg",
    tagline: "Complete wash followed by crisp steam pressing on hangers or folded packs.",
    desc: "Everyday shirts, trousers, and uniforms washed cleanly and finished with wrinkle-free steam pressing.",
    price: "From ₹99 / kg",
    turnaround: "24 Hours",
    features: [
      "Full wash & crisp steam pressing",
      "Hanger or clean flat fold",
      "Live GPS captain tracking",
      "24-hour standard delivery",
    ],
    accentColor: "#05AC5F",
    bgLight: "#F4FBF7",
  },
  {
    id: "dry-clean",
    title: "Specialty Dry Clean",
    category: "Formals & Silk",
    image: "/images/services/dry-cleaning.jpg",
    tagline: "Dedicated dry cleaning for blazers, suits, lehengas, and delicate occasion wear.",
    desc: "Care-label inspection, stain pre-treatment, and breathable garment covers by experienced dry-clean shops.",
    price: "From ₹149 / pc",
    turnaround: "24–48 Hours",
    features: [
      "Care-tag inspection before processing",
      "Suits, blazers, silk sarees & coats",
      "Breathable cover packaging",
      "OTP handover verification",
    ],
    accentColor: "#05AC5F",
    bgLight: "#F4FBF7",
  },
  {
    id: "steam-press",
    title: "Crisp Steam Press",
    category: "Ironing",
    image: "/images/services/steam-iron.jpg",
    tagline: "Temperature-controlled steam pressing for clean garments needing sharp creases.",
    desc: "Quick doorstep pickup and crisp steam pressing so shirts and ethnic wear stay sharp without fabric shine.",
    price: "From ₹19 / pc",
    turnaround: "Within 24 Hours",
    features: [
      "Temperature-controlled steam finish",
      "Gentle on dark & delicate weaves",
      "Hygienic sealed return",
      "15-min express pickup option",
    ],
    accentColor: "#05AC5F",
    bgLight: "#F4FBF7",
  },
  {
    id: "shoe-care",
    title: "Shoe Spa & Care",
    category: "Footwear",
    image: "/images/services/shoe-cleaning.jpg",
    tagline: "Deep brush cleaning, midsole brightening & deodorizing for sneakers and leather shoes.",
    desc: "Material-safe hand cleaning for sneakers, suede, and leather shoes without harsh machine tumbling.",
    price: "From ₹299 / pair",
    turnaround: "48 Hours",
    features: [
      "Midsole & upper deep cleaning",
      "Material-matched gentle brushing",
      "Shape-preserving drying",
      "Pair wrapped cleanly for return",
    ],
    accentColor: "#05AC5F",
    bgLight: "#F4FBF7",
  },
  {
    id: "blankets",
    title: "Blankets & Quilts",
    category: "Heavy Bedding",
    image: "/images/services/blanket-cleaning.jpg",
    tagline: "Full-drum washing & complete drying for razais, comforters, and heavy winter quilts.",
    desc: "High-capacity washing and thorough moisture-free packing delivered straight back to your door.",
    price: "From ₹199 / pc",
    turnaround: "24–48 Hours",
    features: [
      "Large-capacity partner machines",
      "Thorough drying before packing",
      "Doorstep heavy-bag pickup",
      "Separate customer order batching",
    ],
    accentColor: "#05AC5F",
    bgLight: "#F4FBF7",
  },
  {
    id: "curtains",
    title: "Curtains & Home Care",
    category: "Home Textiles",
    image: "/images/services/curtain-cleaning.jpg",
    tagline: "Gentle dust removal, wash & neat panel folding for living room drapes and curtains.",
    desc: "Careful handling around rings, grommets, and pleats for bright, fresh home furnishings.",
    price: "From ₹99 / panel",
    turnaround: "24–48 Hours",
    features: [
      "Eyelet & pleat protection",
      "Panel-by-panel neat folds",
      "Doorstep pickup at your slot",
      "Clear per-panel billing",
    ],
    accentColor: "#05AC5F",
    bgLight: "#F4FBF7",
  },
  {
    id: "express-pickup",
    title: "15-Min Express Pickup",
    category: "Priority Dispatch",
    image: "/images/services/express-laundry.jpg",
    tagline: "Priority Captain reaches your home within ~15 minutes for urgent garment pickup.",
    desc: "Immediate Captain dispatch with live GPS arrival tracking and 24-hour standard delivery.",
    price: "+₹40 Pickup",
    turnaround: "15-Min Pickup · 24h Delivery",
    features: [
      "Priority Captain dispatch in ~15 mins",
      "Live GPS arrival radar",
      "Instant OTP bag sealing",
      "24-hour standard partner delivery",
    ],
    accentColor: "#05AC5F",
    bgLight: "#F4FBF7",
  },
];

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
    area: "Civil Lines, Kasganj",
    quote: "Booked Wash & Steam Iron at 9 AM — Captain picked up in 15 minutes and returned crisply packed next morning.",
  },
  {
    name: "Priya Maheshwari",
    area: "Soron Gate, Kasganj",
    quote: "Separate OTP bag tagging gave complete peace of mind for silk sarees. Zero mix-ups and exact billing.",
  },
  {
    name: "Ankit Gupta",
    area: "Awas Vikas Colony",
    quote: "QuickPress Plus pays for itself cleanly — free pickup and return delivery on ₹249+ weekly orders.",
  },
  {
    name: "Sneha Varshney",
    area: "Nadrai Gate",
    quote: "On-time pickup slot and crisp ironing for office wear without having to follow up with anyone.",
  },
];

const REVIEWS_ROW_2 = [
  {
    name: "Mohit Dixit",
    area: "Laxmi Ganj, Kasganj",
    quote: "Shoe Spa revived my white sneakers better than expected. Digital invoice came straight inside the app.",
  },
  {
    name: "Pooja Kulshrestha",
    area: "Circular Road",
    quote: "Zero haggling, predictable pricing per kg, and smooth Captain coordination right at our gate.",
  },
  {
    name: "Harshvardhan Tomar",
    area: "Agra Road",
    quote: "Our partner store gets steady orders every morning through QuickPress Partner with automated weekly payouts.",
  },
  {
    name: "Deepak Yadav",
    area: "Captain Partner",
    quote: "100% ride fare goes directly to us with zero commission cuts. Clear pickup and return route in-app.",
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
  onSelectService,
  onShowToast,
}: {
  onNavigate?: (page: PageType) => void;
  onOpenModal: (type: ModalType) => void;
  onSelectService: (service: ServiceInfo) => void;
  onShowToast: (msg: string) => void;
}) {
  const pageContainerRef = useRef<HTMLDivElement>(null);
  const [servicesGridRef] = useAutoAnimate<HTMLDivElement>({ duration: 240, easing: "ease-out" });

  const [liveServices, setLiveServices] = useState<(ServiceInfo & { image: string })[]>(DEFAULT_SERVICES);
  const [searchQuery, setSearchQuery] = useState("");
  const [activeFeatureHover, setActiveFeatureHover] = useState<string | null>(null);
  const [otpProtectActive, setOtpProtectActive] = useState(true);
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
    fetch(apiUrl("/api/public/services"))
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!mounted || !Array.isArray(data) || data.length === 0) return;
        const mapped = data.slice(0, 8).map((item: any, idx: number) => {
          const fallback = DEFAULT_SERVICES.find(
            (s) => s.id === item.id || s.title.toLowerCase() === String(item.name || "").toLowerCase()
          );
          return {
            id: item.id || fallback?.id || `svc-${idx}`,
            title: item.name || fallback?.title || "Garment Care",
            category: item.category || fallback?.category || "Daily Care",
            image: item.image || fallback?.image || "/images/services/wash-fold.jpg",
            tagline: item.tagline || fallback?.tagline || "Handled by vetted local laundromat partners.",
            desc: item.description || fallback?.desc || "OTP-verified pickup, separate bag tagging & 24h delivery.",
            price: typeof item.price === "number" ? `From ₹${item.price}` : (item.price || fallback?.price || "From ₹49"),
            turnaround: item.turnaround || fallback?.turnaround || "24 Hours",
            features:
              Array.isArray(item.features) && item.features.length > 0
                ? item.features
                : fallback?.features || ["Separate bag tagging", "OTP handover", "Digital GST invoice"],
            accentColor: "#05AC5F",
            bgLight: "#F4FBF7",
          };
        });
        setLiveServices(mapped);
      })
      .catch(() => {});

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

  const filteredServices = searchQuery.trim()
    ? liveServices.filter(
        (s) =>
          s.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
          s.category.toLowerCase().includes(searchQuery.toLowerCase()) ||
          s.tagline.toLowerCase().includes(searchQuery.toLowerCase())
      )
    : liveServices;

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
          1. PRONTO CLEAN HERO BANNER (Clean White + Cutout Namaste Character)
      ═══════════════════════════════════════════════════════════════════════ */}
      <section className="pt-28 pb-0 sm:pt-32 bg-white">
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

            {/* Right Column: Pronto-Style Clean Cutout Character */}
            <motion.div
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, delay: 0.12, ease: [0.22, 1, 0.36, 1] }}
              className="lg:col-span-5 flex justify-center lg:justify-end self-end"
            >
              <img
                src="/images/hero-pro-namaste.jpg"
                alt="QuickPress Verified Garment Care Professional"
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

          {/* Original 3 Big Squircle App Cards with Old Hover & Scale Animation */}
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

          {/* Crisp 3-Metric Bar below the 3 Apps */}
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
          4. SCROLL APP ANIMATION SHOWCASE ("What's waiting for you on the app?")
      ═══════════════════════════════════════════════════════════════════════ */}
      <section className="py-20 sm:py-28 bg-gradient-to-b from-[#F4FBF7] via-white to-[#F9FAFC] border-b border-[#DDE5ED] relative overflow-hidden">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10 text-center">
          <div className="max-w-3xl mx-auto mb-16 sm:mb-20 pronto-reveal">
            <h2 className="text-4xl sm:text-5xl lg:text-6xl font-bold text-[#0C0C0C] tracking-tight leading-tight mb-4">
              What&apos;s waiting for you <br />
              <span className="text-[#05AC5F]">on the app?</span>
            </h2>
            <p className="text-sm sm:text-lg text-[#4B5563] max-w-xl mx-auto leading-relaxed">
              Our app is packed with features that enable you to schedule doorstep laundry pickups, track Captains live, and view transparent bills.
            </p>
          </div>

          <div className="relative flex flex-col lg:flex-row items-center justify-center gap-8 lg:gap-0 min-h-[620px]">
            {/* Desktop Left 4 Interactive Hover Cards */}
            <div className="hidden lg:flex flex-col gap-6 absolute left-0 top-1/2 -translate-y-1/2 z-20 w-60 text-left">
              <div
                onMouseEnter={() => setActiveFeatureHover("vetted-partners")}
                onMouseLeave={() => setActiveFeatureHover(null)}
                className={`bg-white rounded-2xl p-4 shadow-md border border-[#DDE5ED] flex items-center gap-3.5 hover:scale-110 hover:shadow-xl transition-all duration-300 cursor-pointer ${
                  activeFeatureHover === "vetted-partners" ? "ring-2 ring-[#05AC5F] scale-105" : ""
                }`}
              >
                <div className="w-11 h-11 rounded-2xl bg-[#ECFDF5] text-[#048A4C] flex items-center justify-center shrink-0">
                  <CheckCircle2 className="w-5 h-5" />
                </div>
                <div>
                  <span className="text-sm font-bold text-[#0C0C0C] block">Vetted Partners</span>
                  <span className="text-[11px] text-[#666666] font-medium block">Verified Local Shops</span>
                </div>
              </div>

              <div
                onMouseEnter={() => setActiveFeatureHover("otp-mode")}
                onMouseLeave={() => setActiveFeatureHover(null)}
                className={`bg-white rounded-2xl p-4 shadow-md border border-[#DDE5ED] flex items-center justify-between gap-3 hover:scale-110 hover:shadow-xl transition-all duration-300 cursor-pointer ${
                  activeFeatureHover === "otp-mode" ? "ring-2 ring-[#05AC5F] scale-105" : ""
                }`}
              >
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-2xl bg-[#F4F7F9] text-[#0C0C0C] border border-[#DDE5ED] flex items-center justify-center shrink-0">
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                  <div>
                    <span className="text-sm font-bold text-[#0C0C0C] block">OTP Handover</span>
                    <span className="text-[11px] text-[#666666] font-medium block">Verified Drop</span>
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Toggle OTP Handover highlight"
                  onClick={(e) => {
                    e.stopPropagation();
                    setOtpProtectActive((v) => !v);
                  }}
                  className={`w-10 h-5 rounded-full flex items-center p-0.5 cursor-pointer transition-colors ${
                    otpProtectActive ? "bg-[#05AC5F]" : "bg-gray-300"
                  }`}
                >
                  <div
                    className={`w-4 h-4 rounded-full bg-white shadow-xs transition-transform ${
                      otpProtectActive ? "translate-x-5" : "translate-x-0"
                    }`}
                  />
                </button>
              </div>

              <div
                onMouseEnter={() => setActiveFeatureHover("sneaker-spa")}
                onMouseLeave={() => setActiveFeatureHover(null)}
                className={`bg-white rounded-2xl p-4 shadow-md border border-[#DDE5ED] flex items-center gap-3.5 hover:scale-110 hover:shadow-xl transition-all duration-300 cursor-pointer ${
                  activeFeatureHover === "sneaker-spa" ? "ring-2 ring-[#05AC5F] scale-105" : ""
                }`}
              >
                <div className="w-11 h-11 rounded-2xl bg-[#EFF6FF] text-[#1D4ED8] flex items-center justify-center shrink-0">
                  <Footprints className="w-5 h-5" />
                </div>
                <div>
                  <span className="text-sm font-bold text-[#0C0C0C] block">Sneaker Spa</span>
                  <span className="text-[11px] text-[#666666] font-medium block">Deep Sole Care</span>
                </div>
              </div>

              <div
                onMouseEnter={() => setActiveFeatureHover("bag-tag")}
                onMouseLeave={() => setActiveFeatureHover(null)}
                className={`bg-white rounded-2xl p-4 shadow-md border border-[#DDE5ED] flex items-center gap-3.5 hover:scale-110 hover:shadow-xl transition-all duration-300 cursor-pointer ${
                  activeFeatureHover === "bag-tag" ? "ring-2 ring-[#05AC5F] scale-105" : ""
                }`}
              >
                <div className="w-11 h-11 rounded-2xl bg-[#FFFBEB] text-[#B45309] flex items-center justify-center shrink-0">
                  <Tag className="w-5 h-5" />
                </div>
                <div>
                  <span className="text-sm font-bold text-[#0C0C0C] block">Zero-Mixup QA</span>
                  <span className="text-[11px] text-[#666666] font-medium block">Separate Bag Tag</span>
                </div>
              </div>
            </div>

            {/* Center Real iPhone 15 Pro Scroll Animation Frame */}
            <motion.div
              initial={{ opacity: 0, scale: 0.94, y: 28 }}
              whileInView={{ opacity: 1, scale: 1, y: 0 }}
              viewport={{ once: true, amount: 0.25 }}
              transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
              className="relative z-10 flex justify-center"
            >
              <IPhone15OrderTracking
                onOpenBooking={() => handleGetStartedRedirect()}
                onShowToast={onShowToast}
              />
            </motion.div>

            {/* Desktop Right 4 Interactive Hover Cards */}
            <div className="hidden lg:flex flex-col gap-6 absolute right-0 top-1/2 -translate-y-1/2 z-20 w-60 text-left">
              <div
                onMouseEnter={() => setActiveFeatureHover("steam-press")}
                onMouseLeave={() => setActiveFeatureHover(null)}
                className={`bg-white rounded-2xl p-4 shadow-md border border-[#DDE5ED] flex items-center gap-3.5 hover:scale-110 hover:shadow-xl transition-all duration-300 cursor-pointer ${
                  activeFeatureHover === "steam-press" ? "ring-2 ring-[#05AC5F] scale-105" : ""
                }`}
              >
                <div className="w-11 h-11 rounded-2xl bg-[#FFFBEB] text-[#B45309] flex items-center justify-center shrink-0">
                  <Sparkles className="w-5 h-5" />
                </div>
                <div>
                  <span className="text-sm font-bold text-[#0C0C0C] block">Steam Ironing</span>
                  <span className="text-[11px] text-[#666666] font-medium block">Crisp Packaging</span>
                </div>
              </div>

              <div
                onMouseEnter={() => setActiveFeatureHover("gst-bills")}
                onMouseLeave={() => setActiveFeatureHover(null)}
                className={`bg-white rounded-2xl p-4 shadow-md border border-[#DDE5ED] flex items-center gap-3.5 hover:scale-110 hover:shadow-xl transition-all duration-300 cursor-pointer ${
                  activeFeatureHover === "gst-bills" ? "ring-2 ring-[#05AC5F] scale-105" : ""
                }`}
              >
                <div className="w-11 h-11 rounded-2xl bg-[#EFF6FF] text-[#1D4ED8] flex items-center justify-center shrink-0">
                  <Receipt className="w-5 h-5" />
                </div>
                <div>
                  <span className="text-sm font-bold text-[#0C0C0C] block">Transparent Bills</span>
                  <span className="text-[11px] text-[#048A4C] font-semibold block">Digital GST Invoice</span>
                </div>
              </div>

              <div
                onMouseEnter={() => setActiveFeatureHover("gps-route")}
                onMouseLeave={() => setActiveFeatureHover(null)}
                className={`bg-white rounded-2xl p-4 shadow-md border border-[#DDE5ED] flex items-center gap-3.5 hover:scale-110 hover:shadow-xl transition-all duration-300 cursor-pointer ${
                  activeFeatureHover === "gps-route" ? "ring-2 ring-[#05AC5F] scale-105" : ""
                }`}
              >
                <div className="w-11 h-11 rounded-2xl bg-[#F4F7F9] text-[#0C0C0C] border border-[#DDE5ED] flex items-center justify-center shrink-0">
                  <Navigation className="w-5 h-5" />
                </div>
                <div>
                  <span className="text-sm font-bold text-[#0C0C0C] block">Live GPS Radar</span>
                  <span className="text-[11px] text-[#666666] font-medium block">Captain Map View</span>
                </div>
              </div>

              <div
                onMouseEnter={() => setActiveFeatureHover("express")}
                onMouseLeave={() => setActiveFeatureHover(null)}
                className={`bg-white rounded-2xl p-4 shadow-md border border-[#DDE5ED] flex items-center gap-3.5 hover:scale-110 hover:shadow-xl transition-all duration-300 cursor-pointer ${
                  activeFeatureHover === "express" ? "ring-2 ring-[#05AC5F] scale-105" : ""
                }`}
              >
                <div className="w-11 h-11 rounded-2xl bg-[#ECFDF5] text-[#048A4C] flex items-center justify-center shrink-0">
                  <Zap className="w-5 h-5" />
                </div>
                <div>
                  <span className="text-sm font-bold text-[#0C0C0C] block">15-Min Pickup</span>
                  <span className="text-[11px] text-[#048A4C] font-semibold block">Express Dispatch</span>
                </div>
              </div>
            </div>

            {/* Mobile Grid Summary for Feature Cards */}
            <div className="lg:hidden grid grid-cols-2 gap-3 w-full max-w-md mt-4">
              {[
                { label: "Vetted Partners", sub: "Verified Local Hubs" },
                { label: "OTP Handover", sub: "Pickup & Drop Lock" },
                { label: "15-Min Pickup", sub: "Express Dispatch" },
                { label: "Digital Invoice", sub: "GST Compliant Bills" },
              ].map((m) => (
                <div key={m.label} className="rounded-2xl bg-white border border-[#DDE5ED] p-3.5 text-left">
                  <p className="text-xs font-bold text-[#0C0C0C]">{m.label}</p>
                  <p className="text-[11px] text-[#666666]">{m.sub}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ═══════════════════════════════════════════════════════════════════════
          5. PRONTO "OUR SERVICES" SEARCHABLE PHOTO GRID (#FFFFFF)
      ═══════════════════════════════════════════════════════════════════════ */}
      <section id="services" className="py-20 sm:py-24 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-12 pronto-reveal">
            <div>
              <span className="text-xs font-bold tracking-[0.2em] uppercase text-[#048A4C] block mb-2">
                OUR SERVICES
              </span>
              <h2 className="text-3xl sm:text-5xl font-bold tracking-[-0.04em] text-[#0C0C0C]">
                Book trusted garment care.
              </h2>
              <p className="text-sm sm:text-base text-[#333333] mt-2">
                Transparent flat pricing across verified neighborhood laundromat partners.
              </p>
            </div>

            <div className="relative w-full md:w-80">
              <Search className="w-4 h-4 text-[#666666] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search wash, dry clean, shoes..."
                className="w-full pl-10 pr-4 py-2.5 rounded-2xl bg-[#F9FAFC] border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C]"
              />
            </div>
          </div>

          <div ref={servicesGridRef} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {filteredServices.map((svc) => (
              <motion.div
                key={svc.id}
                whileHover={{ y: -4 }}
                onClick={() => onSelectService(svc)}
                className="group rounded-3xl bg-[#F9FAFC] hover:bg-white border border-[#DDE5ED] hover:border-[#05AC5F] p-4 flex flex-col justify-between transition-all cursor-pointer"
              >
                <div>
                  <div className="aspect-[4/3] w-full rounded-2xl overflow-hidden bg-white border border-[#DDE5ED] mb-4">
                    <img
                      src={svc.image}
                      alt={svc.title}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2 text-xs mb-1">
                    <span className="text-[#666666] font-medium">{svc.category}</span>
                    <span className="font-bold text-[#048A4C]">{svc.price}</span>
                  </div>
                  <h3 className="font-accent text-lg font-bold text-[#0C0C0C]">{svc.title}</h3>
                  <p className="text-xs text-[#666666] mt-1 leading-relaxed line-clamp-2">{svc.tagline}</p>
                </div>

                <div className="mt-4 pt-3 border-t border-[#DDE5ED] flex items-center justify-between text-xs font-semibold text-[#0C0C0C]">
                  <span className="text-[#666666] font-normal">{svc.turnaround}</span>
                  <ArrowRight className="w-4 h-4 text-[#05AC5F] group-hover:translate-x-1 transition-transform" />
                </div>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* ═══════════════════════════════════════════════════════════════════════
          6. PRONTO "HOW IT WORKS" — LIGHT SURFACE + EMERALD CARDS
      ═══════════════════════════════════════════════════════════════════════ */}
      <section id="how-it-works" className="py-20 sm:py-24 bg-[#F4F7F9] border-y border-[#DDE5ED]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl mb-14 pronto-reveal">
            <span className="text-xs font-bold tracking-[0.2em] uppercase text-[#048A4C] block mb-2">
              HOW IT WORKS
            </span>
            <h2 className="text-3xl sm:text-5xl font-bold tracking-[-0.04em] text-[#0C0C0C]">
              Simple steps to fresh clothes.
            </h2>
            <p className="text-sm sm:text-base text-[#333333] mt-3">
              Follow these three steps from doorstep pickup to verified 24-hour delivery.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-7">
            {[
              {
                step: "STEP 1",
                title: "Pick Your Service & Slot",
                desc: "Select Wash & Fold, Steam Iron, or Dry Clean and choose an instant 15-minute pickup or preferred window.",
                screenTitle: "Select Laundry Care",
                screenStatus: "Wash & Steam Iron · ₹99/kg",
                screenChip: "Instant 15-Min Pickup",
              },
              {
                step: "STEP 2",
                title: "OTP Bag Seal at Door",
                desc: "Captain confirms your Pickup OTP at doorstep and drops your tagged batch at your chosen local partner store.",
                screenTitle: "Bag Tagged Separately",
                screenStatus: "Order #QP-4829 Sealed",
                screenChip: "OTP Verified Handover",
              },
              {
                step: "STEP 3",
                title: "24h Return & Digital Invoice",
                desc: "Track return Captain arrival live on the map and receive your clean clothes with a clear GST tax invoice.",
                screenTitle: "Out For Delivery",
                screenStatus: "Arriving in 12 mins",
                screenChip: "Digital Invoice Ready",
              },
            ].map((item) => (
              <div key={item.step} className="pronto-reveal flex flex-col">
                <div className="rounded-3xl bg-[#05AC5F] p-6 min-h-[260px] flex flex-col justify-between shadow-sm">
                  <div className="flex items-center justify-between text-white text-xs font-bold">
                    <span className="px-3 py-1 rounded-full bg-white/20">{item.screenChip}</span>
                    <span>{item.step}</span>
                  </div>

                  <div className="rounded-2xl bg-white p-5 shadow-md mt-6">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[#048A4C]">
                      QuickPress App
                    </p>
                    <p className="text-base font-bold text-[#0C0C0C] mt-1">{item.screenTitle}</p>
                    <p className="text-xs text-[#666666] mt-1">{item.screenStatus}</p>
                  </div>
                </div>

                <div className="pt-5">
                  <span className="text-xs font-bold tracking-widest uppercase text-[#048A4C]">{item.step}</span>
                  <h3 className="font-accent text-2xl font-bold text-[#0C0C0C] mt-1">{item.title}</h3>
                  <p className="text-sm text-[#333333] mt-2 leading-relaxed">{item.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ═══════════════════════════════════════════════════════════════════════
          7. PRONTO DUAL-ROW COUNTER-SCROLLING TESTIMONIAL MARQUEE
      ═══════════════════════════════════════════════════════════════════════ */}
      <section className="py-20 bg-white overflow-hidden">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mb-12 text-center">
          <span className="text-xs font-bold tracking-[0.2em] uppercase text-[#048A4C] block mb-2">
            OUR TESTIMONIALS
          </span>
          <h2 className="text-3xl sm:text-5xl font-bold tracking-[-0.04em] text-[#0C0C0C]">
            Loved by Kasganj homes.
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
          8. QUICKPRESS PLUS LIGHT BENEFITS BAR + ACCORDION FAQS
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
          9. PRONTO SIGNATURE MINT CLOSING CTA CARD + QR PHONE
      ═══════════════════════════════════════════════════════════════════════ */}
      <section className="py-16 px-4 sm:px-6 lg:px-8 bg-white">
        <div
          className="max-w-6xl mx-auto rounded-3xl p-8 sm:p-12 lg:p-14 border border-[#BFE3CE]"
          style={{ background: "linear-gradient(135deg, #E8F5EE 0%, #C5E5D2 100%)" }}
        >
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
            <div className="lg:col-span-7 space-y-5 text-left">
              <h2 className="text-3xl sm:text-5xl font-bold tracking-[-0.04em] text-[#0C0C0C] leading-[1.08]">
                Get trusted laundry care in minutes.
              </h2>
              <p className="text-sm sm:text-base text-[#1C1C1C] max-w-lg">
                Download QuickPress on your phone to book 15-minute pickup, track your Captain live, and unlock Plus delivery savings.
              </p>

              <form onSubmit={handleSendAppLinks} className="flex flex-col sm:flex-row gap-2.5 max-w-md pt-1">
                <div className="relative flex-1">
                  <Mail className="w-4 h-4 text-[#666666] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    value={emailInput}
                    onChange={(e) => setEmailInput(e.target.value)}
                    placeholder="Enter email for app download link"
                    className="w-full pl-10 pr-3 py-3 rounded-xl bg-white border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={isSubmittingEmail}
                  className="px-5 py-3 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer shrink-0"
                >
                  {isSubmittingEmail ? "Sending..." : "Send Link"}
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
                  className="inline-flex items-center gap-2.5 px-4 py-2.5 rounded-xl bg-white border border-[#DDE5ED] hover:border-[#05AC5F] text-[#0C0C0C] transition-colors"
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
                  className="inline-flex items-center gap-2.5 px-4 py-2.5 rounded-xl bg-white border border-[#DDE5ED] hover:border-[#05AC5F] text-[#0C0C0C] transition-colors cursor-pointer"
                >
                  <IconApple className="w-5 h-5 text-[#0C0C0C]" />
                  <div className="leading-tight text-left">
                    <span className="text-[9px] uppercase tracking-wider text-[#666666] block">iOS App Store</span>
                    <span className="text-xs font-bold block">Launch QuickPress</span>
                  </div>
                </button>
              </div>
            </div>

            <div className="lg:col-span-5 flex justify-center lg:justify-end">
              <div className="w-64 rounded-[36px] p-3 bg-white border border-[#BFE3CE] shadow-lg">
                <div className="rounded-[26px] bg-[#F9FAFC] border border-[#DDE5ED] p-6 flex flex-col items-center text-center">
                  <div className="w-14 h-2 bg-[#DDE5ED] rounded-full mb-4" />
                  <p className="text-xs font-semibold text-[#0C0C0C] mb-4">Scan QR to download app</p>
                  <div className="p-3 rounded-2xl bg-white border border-[#DDE5ED]">
                    <QRCodeSVG value="https://withquickpress.com" size={140} fgColor="#0C0C0C" bgColor="#FFFFFF" />
                  </div>
                  <p className="text-[11px] font-semibold text-[#048A4C] mt-3">withquickpress.com</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

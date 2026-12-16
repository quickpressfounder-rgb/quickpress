import React, { useState, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { QRCodeSVG } from "qrcode.react";
import {
  MapPin,
  Crosshair,
  ChevronDown,
  Search,
  ArrowRight,
  Clock,
  Tag,
  ShieldCheck,
  Navigation,
  Shirt,
  FileText,
  Crown,
  CheckCircle2,
  Mail,
  Star,
} from "lucide-react";
import { apiUrl } from "@/utils/api";
import { PageType, ModalType, ServiceInfo } from "@/types";
import { IPhone15OrderTracking } from "@/components/IPhone15OrderTracking";
import { AreaUnavailableModal } from "@/components/AreaUnavailableModal";
import { IconApple, IconGooglePlay } from "@/components/Icons";
import { handleGetStartedRedirect } from "@/utils/storeRedirect";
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
    accentColor: "#1C1C1C",
    bgLight: "#F8FAFC",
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
    accentColor: "#1C1C1C",
    bgLight: "#F8FAFC",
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
    accentColor: "#1C1C1C",
    bgLight: "#F8FAFC",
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
    accentColor: "#1C1C1C",
    bgLight: "#F8FAFC",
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
    accentColor: "#1C1C1C",
    bgLight: "#F8FAFC",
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
    accentColor: "#1C1C1C",
    bgLight: "#F8FAFC",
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
    accentColor: "#1C1C1C",
    bgLight: "#F8FAFC",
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
    accentColor: "#1C1C1C",
    bgLight: "#F8FAFC",
  },
];

const SERVICEABLE_LOCALITIES = [
  { name: "Soron Gate & Central Market, Kasganj", places: "6 Partner Hubs", eta: "15-min pickup", available: true },
  { name: "Civil Lines & Laxmi Ganj, Kasganj", places: "5 Partner Hubs", eta: "15-min pickup", available: true },
  { name: "Nadrai Gate & Circular Road, Kasganj", places: "4 Partner Hubs", eta: "20-min pickup", available: true },
  { name: "Agra Road & Awas Vikas Colony, Kasganj", places: "4 Partner Hubs", eta: "20-min pickup", available: true },
  { name: "Maroncha Processing Corridor, Kasganj", places: "3 Partner Hubs", eta: "25-min pickup", available: true },
];

const EXPANSION_LOCALITIES = [
  { name: "Delhi NCR (Gurugram / Noida / Delhi)", places: "Upcoming", eta: "Notify Me", available: false },
  { name: "Agra (Taj Nagari & Dayalbagh)", places: "Upcoming", eta: "Notify Me", available: false },
  { name: "Aligarh (AMU & Centre Point)", places: "Upcoming", eta: "Notify Me", available: false },
  { name: "Bareilly (Civil Lines)", places: "Upcoming", eta: "Notify Me", available: false },
  { name: "Lucknow (Gomti Nagar)", places: "Upcoming", eta: "Notify Me", available: false },
];

function getDistanceFromKasganjKm(lat: number, lon: number): number {
  const kasganjLat = 27.8083;
  const kasganjLon = 78.6453;
  const R = 6371;
  const dLat = ((lat - kasganjLat) * Math.PI) / 180;
  const dLon = ((lon - kasganjLon) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((kasganjLat * Math.PI) / 180) *
      Math.cos((lat * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

const REVIEWS = [
  {
    name: "Raghavendra Chauhan",
    area: "Civil Lines, Kasganj",
    quote: "Ordered Wash & Steam Iron at 9 AM — Captain picked up within 15 minutes and delivered neatly packed the next morning.",
  },
  {
    name: "Priya Maheshwari",
    area: "Soron Gate, Kasganj",
    quote: "Separate OTP bag tagging gave complete peace of mind for silk sarees. Zero mix-ups and clear billing.",
  },
  {
    name: "Ankit Gupta",
    area: "Awas Vikas Colony",
    quote: "QuickPress Plus makes weekly family laundry simple with free delivery on orders ₹249+.",
  },
  {
    name: "Mohit Dixit",
    area: "Laxmi Ganj, Kasganj",
    quote: "Shoe Spa cleaned my white sneakers really well, and the GST invoice arrived right in the app.",
  },
];

const FAQS = [
  {
    q: "How does QuickPress's 15-Min Express Pickup work?",
    a: "When you choose Express Pickup in the Customer App, a nearby QuickPress Captain is dispatched to reach your doorstep in around 15 minutes. Clothes are tagged with OTP verification and delivered within 24 hours standard turnaround.",
  },
  {
    q: "Is QuickPress a marketplace connecting local laundromats?",
    a: "Yes. Operated by QUICKPRESS TECHNOLOGIES PRIVATE LIMITED, QuickPress connects you with vetted & verified local laundromat partners while handling digital orders, OTP bag tagging, GPS pickup/delivery, and tax invoices.",
  },
  {
    q: "How does QuickPress Plus free delivery work (0–5 km vs 5–8 km)?",
    a: "QuickPress Plus members receive ₹0 delivery on ₹249+ orders from partner shops within 5 km, and free delivery on ₹399+ orders for extended 5–8 km shops within monthly plan limits.",
  },
  {
    q: "How do GST tax invoices work?",
    a: "GST-registered partners include 18% laundry GST under SAC 9997, while unregistered local shops carry 0% item GST with zero surprise markup. Platform & delivery charges include clean digital 18% GST invoices.",
  },
];

const APP_FEATURES_LEFT = [
  { icon: Clock, title: "15-Min Pickup" },
  { icon: Tag, title: "Separate Bag Tag" },
  { icon: Shirt, title: "Crisp Steam Iron" },
  { icon: CheckCircle2, title: "Vetted Partners" },
];

const APP_FEATURES_RIGHT = [
  { icon: Navigation, title: "Live GPS Radar" },
  { icon: ShieldCheck, title: "OTP Handover" },
  { icon: Crown, title: "Plus Free Delivery" },
  { icon: FileText, title: "GST Invoices" },
];

export function HomePage({
  onNavigate,
  onOpenModal,
  onSelectService,
  onShowToast,
}: {
  onNavigate: (page: PageType) => void;
  onOpenModal: (type: ModalType) => void;
  onSelectService: (service: ServiceInfo) => void;
  onShowToast: (msg: string) => void;
}) {
  const scaleSectionRef = useRef<HTMLDivElement>(null);

  const [liveServices, setLiveServices] = useState<(ServiceInfo & { image: string })[]>(DEFAULT_SERVICES);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedLocation, setSelectedLocation] = useState("Soron Gate & Central Market, Kasganj");
  const [isServiceAvailable, setIsServiceAvailable] = useState(true);
  const [isLocationDropdownOpen, setIsLocationDropdownOpen] = useState(false);
  const [isDetectingLocation, setIsDetectingLocation] = useState(false);
  const [unavailableCityName, setUnavailableCityName] = useState("");
  const [isUnavailableModalOpen, setIsUnavailableModalOpen] = useState(false);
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

  // GSAP ScrollTrigger parallax on Zomato-style floating real photos
  useEffect(() => {
    const ctx = gsap.context(() => {
      gsap.to(".qp-float-photo-left", {
        y: -48,
        ease: "none",
        scrollTrigger: {
          trigger: scaleSectionRef.current,
          start: "top bottom",
          end: "bottom top",
          scrub: 1,
        },
      });
      gsap.to(".qp-float-photo-right", {
        y: 44,
        ease: "none",
        scrollTrigger: {
          trigger: scaleSectionRef.current,
          start: "top bottom",
          end: "bottom top",
          scrub: 1,
        },
      });
    }, scaleSectionRef);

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
            accentColor: "#1C1C1C",
            bgLight: "#F8FAFC",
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

  const handleDetectCurrentLocation = () => {
    if (typeof window === "undefined" || !navigator.geolocation) {
      onShowToast("Geolocation is not supported by your browser.");
      return;
    }
    setIsDetectingLocation(true);
    setIsLocationDropdownOpen(false);
    onShowToast("Detecting GPS location...");

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { latitude, longitude } = pos.coords;
        try {
          const distKm = getDistanceFromKasganjKm(latitude, longitude);
          let placeName = "Kasganj, Uttar Pradesh";
          try {
            const res = await fetch(
              `https://nominatim.openstreetmap.org/reverse?lat=${latitude}&lon=${longitude}&format=json&addressdetails=1`,
              { headers: { "Accept-Language": "en" } }
            );
            if (res.ok) {
              const data = await res.json();
              const addr = data.address || {};
              const city = addr.city || addr.town || addr.village || addr.suburb || addr.county || "";
              const state = addr.state || "";
              if (city) placeName = state ? `${city}, ${state}` : city;
            }
          } catch {}
          const lower = placeName.toLowerCase();
          const ok = distKm <= 35 || lower.includes("kasganj") || lower.includes("soron") || lower.includes("bilram");
          setSelectedLocation(placeName);
          setIsServiceAvailable(ok);
          setUnavailableCityName(ok ? "" : placeName);
          onShowToast(ok ? `${placeName} is active for 15-min pickup.` : `${placeName} is opening soon. Join waitlist.`);
        } finally {
          setIsDetectingLocation(false);
        }
      },
      () => {
        setIsDetectingLocation(false);
        onShowToast("Location access denied. Select an area from the dropdown.");
      },
      { timeout: 8000, enableHighAccuracy: true }
    );
  };

  const handleSelectLocality = (loc: { name: string; available: boolean }) => {
    setSelectedLocation(loc.name);
    setIsLocationDropdownOpen(false);
    setIsServiceAvailable(loc.available);
    setUnavailableCityName(loc.available ? "" : loc.name);
    if (!loc.available) {
      setIsUnavailableModalOpen(true);
    } else {
      onShowToast(`Service area set to ${loc.name}`);
    }
  };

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
    <div className="bg-white text-[#1C1C1C]">
      {/* ═══════════════════════════════════════════════════════════════════════
          1. ZOMATO EDITORIAL CLEAN HERO (Light White Canvas + Black Typography + Real Photography)
      ═══════════════════════════════════════════════════════════════════════ */}
      <section className="pt-28 pb-16 sm:pt-32 sm:pb-20 bg-white border-b border-[#E5E7EB]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            {/* Left Copy & Location Action Bar */}
            <div className="lg:col-span-6 space-y-6 text-left">
              <motion.h1
                initial={{ opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
                className="text-4xl sm:text-5xl lg:text-[60px] font-bold tracking-[-0.03em] leading-[1.08] text-[#1C1C1C]"
              >
                India&apos;s doorstep laundry &amp; dry clean app
              </motion.h1>

              <motion.p
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.45, delay: 0.08 }}
                className="text-base sm:text-lg text-[#4B5563] max-w-xl leading-relaxed font-normal"
              >
                15-minute express doorstep pickup, separate bag tagging at vetted local laundromats, and 24-hour standard delivery.
              </motion.p>

              {/* Clean Flat Zomato-Style Location Bar */}
              <div className="relative max-w-xl pt-1">
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 p-2 rounded-xl bg-white border border-[#D1D5DB] shadow-xs">
                  <button
                    type="button"
                    onClick={() => setIsLocationDropdownOpen((o) => !o)}
                    className="flex-1 flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg hover:bg-[#F8F9FA] transition-colors cursor-pointer text-left min-w-0"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <MapPin className="w-4 h-4 shrink-0 text-[#05AC5F]" />
                      <span className="text-xs sm:text-sm font-medium text-[#1C1C1C] truncate">
                        {selectedLocation}
                      </span>
                    </span>
                    <ChevronDown className="w-4 h-4 text-[#6B7280] shrink-0" />
                  </button>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleDetectCurrentLocation}
                      disabled={isDetectingLocation}
                      className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-lg bg-[#F8F9FA] hover:bg-[#F3F4F6] border border-[#E5E7EB] text-xs font-medium text-[#1C1C1C] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Crosshair className={`w-3.5 h-3.5 text-[#1C1C1C] ${isDetectingLocation ? "animate-spin" : ""}`} />
                      <span>{isDetectingLocation ? "Locating..." : "Use GPS"}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        isServiceAvailable ? handleGetStartedRedirect() : setIsUnavailableModalOpen(true)
                      }
                      className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-lg bg-[#05AC5F] hover:bg-[#048A4C] text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <span>{isServiceAvailable ? "Order Now" : "Notify Me"}</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Dropdown */}
                <AnimatePresence>
                  {isLocationDropdownOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: 6 }}
                      className="absolute left-0 right-0 mt-2 rounded-xl bg-white border border-[#E5E7EB] shadow-xl p-2 z-50 max-h-72 overflow-y-auto"
                    >
                      <div className="px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-[#048A4C]">
                        Active Zones (15-Min Pickup)
                      </div>
                      {SERVICEABLE_LOCALITIES.map((loc) => (
                        <button
                          key={loc.name}
                          type="button"
                          onClick={() => handleSelectLocality(loc)}
                          className="w-full flex items-center justify-between px-3 py-2 rounded-lg hover:bg-[#F8F9FA] text-left text-xs text-[#1C1C1C] transition-colors cursor-pointer"
                        >
                          <span className="truncate font-medium">{loc.name}</span>
                          <span className="text-[11px] text-[#05AC5F] font-semibold shrink-0 ml-2">{loc.eta}</span>
                        </button>
                      ))}
                      <div className="px-3 py-1.5 mt-1 text-[11px] font-bold uppercase tracking-wider text-[#6B7280] border-t border-[#E5E7EB]">
                        Upcoming Cities
                      </div>
                      {EXPANSION_LOCALITIES.map((loc) => (
                        <button
                          key={loc.name}
                          type="button"
                          onClick={() => handleSelectLocality(loc)}
                          className="w-full flex items-center justify-between px-3 py-2 rounded-lg hover:bg-[#F8F9FA] text-left text-xs text-[#6B7280] transition-colors cursor-pointer"
                        >
                          <span className="truncate">{loc.name}</span>
                          <span className="text-[11px] shrink-0 ml-2">{loc.eta}</span>
                        </button>
                      ))}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {/* Clean Store Badges (Flat White + Crisp Border) */}
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <a
                  href={APK_CUSTOMER_DOWNLOAD_URL}
                  download
                  className="inline-flex items-center gap-3 px-4 py-2.5 rounded-xl bg-white border border-[#D1D5DB] hover:border-[#1C1C1C] text-[#1C1C1C] transition-colors"
                >
                  <IconGooglePlay className="w-6 h-6 text-[#05AC5F]" />
                  <div className="text-left leading-tight">
                    <span className="text-[10px] font-medium uppercase tracking-wider text-[#6B7280] block">
                      GET ANDROID APK
                    </span>
                    <span className="text-sm font-bold block">QuickPress Customer</span>
                  </div>
                </a>

                <button
                  type="button"
                  onClick={() => handleGetStartedRedirect()}
                  className="inline-flex items-center gap-3 px-4 py-2.5 rounded-xl bg-white border border-[#D1D5DB] hover:border-[#1C1C1C] text-[#1C1C1C] transition-colors cursor-pointer"
                >
                  <IconApple className="w-6 h-6 text-[#1C1C1C]" />
                  <div className="text-left leading-tight">
                    <span className="text-[10px] font-medium uppercase tracking-wider text-[#6B7280] block">
                      Download on the
                    </span>
                    <span className="text-sm font-bold block">App Store</span>
                  </div>
                </button>
              </div>

              <a
                href="#scale-story"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#596378] hover:text-[#1C1C1C] pt-2 transition-colors"
              >
                <span>Scroll down</span>
                <ChevronDown className="w-4 h-4 animate-bounce text-[#1C1C1C]" />
              </a>
            </div>

            {/* Right Real Editorial Photography Grid (Zero AI Clipart) */}
            <div className="lg:col-span-6">
              <div className="grid grid-cols-2 gap-4">
                <motion.div
                  initial={{ opacity: 0, y: 16 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.45, delay: 0.08 }}
                  className="space-y-4"
                >
                  <div className="rounded-2xl overflow-hidden border border-[#E5E7EB] bg-[#F8F9FA] aspect-[4/3]">
                    <img
                      src="/images/services/wash-fold.jpg"
                      alt="Clean neatly folded cotton clothes"
                      className="w-full h-full object-cover hover:scale-105 transition-transform duration-500"
                    />
                  </div>
                  <div className="rounded-2xl overflow-hidden border border-[#E5E7EB] bg-[#F8F9FA] aspect-[4/4]">
                    <img
                      src="/images/services/steam-iron.jpg"
                      alt="Crisp steam ironing finish"
                      className="w-full h-full object-cover hover:scale-105 transition-transform duration-500"
                    />
                  </div>
                </motion.div>

                <motion.div
                  initial={{ opacity: 0, y: 16 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.45, delay: 0.16 }}
                  className="space-y-4 pt-6"
                >
                  <div className="rounded-2xl overflow-hidden border border-[#E5E7EB] bg-[#F8F9FA] aspect-[4/4]">
                    <img
                      src="/images/services/dry-cleaning.jpg"
                      alt="Fresh dry cleaned formal wear on hangers"
                      className="w-full h-full object-cover hover:scale-105 transition-transform duration-500"
                    />
                  </div>
                  <div className="rounded-2xl overflow-hidden border border-[#E5E7EB] bg-[#F8F9FA] aspect-[4/3]">
                    <img
                      src="/images/services/shoe-cleaning.jpg"
                      alt="Sneaker and footwear spa care"
                      className="w-full h-full object-cover hover:scale-105 transition-transform duration-500"
                    />
                  </div>
                </motion.div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ═══════════════════════════════════════════════════════════════════════
          2. ZOMATO FLOATING CUTOUT PHOTOS & CENTER SCALE PILL (#FFFFFF)
      ═══════════════════════════════════════════════════════════════════════ */}
      <section
        id="scale-story"
        ref={scaleSectionRef}
        className="relative py-20 sm:py-28 bg-white overflow-hidden"
      >
        {/* Real Photography Edge Floating Anchors (GSAP ScrollTrigger Scrub) */}
        <img
          src="/images/services/wash-fold.jpg"
          alt=""
          aria-hidden="true"
          className="qp-float-photo-left hidden lg:block w-36 h-36 rounded-3xl object-cover border border-[#E5E7EB] shadow-md absolute top-14 left-10 pointer-events-none"
        />
        <img
          src="/images/services/shoe-cleaning.jpg"
          alt=""
          aria-hidden="true"
          className="qp-float-photo-left hidden lg:block w-32 h-32 rounded-3xl object-cover border border-[#E5E7EB] shadow-md absolute bottom-12 left-16 pointer-events-none"
        />
        <img
          src="/images/services/dry-cleaning.jpg"
          alt=""
          aria-hidden="true"
          className="qp-float-photo-right hidden lg:block w-36 h-36 rounded-3xl object-cover border border-[#E5E7EB] shadow-md absolute top-14 right-10 pointer-events-none"
        />
        <img
          src="/images/services/blanket-cleaning.jpg"
          alt=""
          aria-hidden="true"
          className="qp-float-photo-right hidden lg:block w-32 h-32 rounded-3xl object-cover border border-[#E5E7EB] shadow-md absolute bottom-12 right-16 pointer-events-none"
        />

        <div className="relative z-10 max-w-4xl mx-auto px-4 sm:px-6 text-center">
          <h2 className="text-3xl sm:text-5xl lg:text-[56px] font-bold tracking-[-0.03em] leading-[1.1] text-[#1C1C1C]">
            Better garment care for more people
          </h2>
          <p className="text-base sm:text-lg text-[#4B5563] max-w-2xl mx-auto mt-4 leading-relaxed">
            Built with local neighborhood laundromats so your everyday laundry, dry cleaning, and shoe care happen cleanly with zero guesswork.
          </p>

          {/* Zomato Horizontal Single Elevated Stat Bar */}
          <div className="mt-12 grid grid-cols-1 md:grid-cols-3 rounded-2xl bg-white border border-[#E5E7EB] shadow-[0_10px_30px_rgba(0,0,0,0.04)] divide-y md:divide-y-0 md:divide-x divide-[#E5E7EB]">
            {[
              { stat: "15 Mins", label: "Express Doorstep Pickup" },
              { stat: "24 Hours", label: "Standard Partner Delivery" },
              { stat: "100% OTP", label: "Separate Bag Verification" },
            ].map((item) => (
              <div key={item.stat} className="px-6 py-7 flex flex-col items-center justify-center">
                <span className="text-3xl sm:text-4xl font-bold text-[#1C1C1C]">{item.stat}</span>
                <span className="text-xs sm:text-sm text-[#596378] mt-1 font-medium">{item.label}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ═══════════════════════════════════════════════════════════════════════
          3. ZOMATO "WHAT'S WAITING FOR YOU ON THE APP?" (Light Soft Gradient + Real Phone)
      ═══════════════════════════════════════════════════════════════════════ */}
      <section className="py-20 sm:py-24 bg-gradient-to-b from-[#F4F7FA] to-white border-y border-[#E5E7EB]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto mb-14">
            <h2 className="text-3xl sm:text-5xl font-bold tracking-[-0.03em] text-[#1C1C1C]">
              What&apos;s waiting for you on the app?
            </h2>
            <p className="text-sm sm:text-base text-[#596378] mt-3">
              Clean ordering, live Captain tracking, and clear tax invoices inside one lightweight app.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            {/* Left 4 White Feature Cards (Clean Black Text & Stroke Icon) */}
            <div className="lg:col-span-4 grid grid-cols-2 gap-4">
              {APP_FEATURES_LEFT.map((feat) => {
                const Icon = feat.icon;
                return (
                  <motion.div
                    key={feat.title}
                    whileHover={{ y: -4 }}
                    className="p-5 rounded-2xl bg-white border border-[#E5E7EB] shadow-xs flex flex-col items-center text-center justify-center gap-3 min-h-[132px]"
                  >
                    <Icon className="w-7 h-7 text-[#1C1C1C]" strokeWidth={1.75} />
                    <span className="text-sm font-semibold text-[#1C1C1C]">{feat.title}</span>
                  </motion.div>
                );
              })}
            </div>

            {/* Center Clean iPhone Frame (Zero Neon Glow) */}
            <div className="lg:col-span-4 flex justify-center">
              <div className="w-full max-w-[320px]">
                <IPhone15OrderTracking onOpenBooking={() => handleGetStartedRedirect()} onShowToast={onShowToast} />
              </div>
            </div>

            {/* Right 4 White Feature Cards */}
            <div className="lg:col-span-4 grid grid-cols-2 gap-4">
              {APP_FEATURES_RIGHT.map((feat) => {
                const Icon = feat.icon;
                return (
                  <motion.div
                    key={feat.title}
                    whileHover={{ y: -4 }}
                    className="p-5 rounded-2xl bg-white border border-[#E5E7EB] shadow-xs flex flex-col items-center text-center justify-center gap-3 min-h-[132px]"
                  >
                    <Icon className="w-7 h-7 text-[#1C1C1C]" strokeWidth={1.75} />
                    <span className="text-sm font-semibold text-[#1C1C1C]">{feat.title}</span>
                  </motion.div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* ═══════════════════════════════════════════════════════════════════════
          4. SERVICES CATALOG GRID WITH REAL PHOTOGRAPHY (#FFFFFF)
      ═══════════════════════════════════════════════════════════════════════ */}
      <section id="services" className="py-20 sm:py-24 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-12">
            <div>
              <h2 className="text-3xl sm:text-5xl font-bold tracking-[-0.03em] text-[#1C1C1C]">
                Laundry &amp; care services
              </h2>
              <p className="text-sm sm:text-base text-[#596378] mt-2">
                Transparent local store rates. Click any card to view service inclusions.
              </p>
            </div>

            <div className="relative w-full md:w-80">
              <Search className="w-4 h-4 text-[#6B7280] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search wash, dry clean, shoes..."
                className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#F8F9FA] border border-[#D1D5DB] focus:border-[#1C1C1C] focus:outline-none text-sm text-[#1C1C1C]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {filteredServices.map((svc) => (
              <motion.div
                key={svc.id}
                whileHover={{ y: -4 }}
                onClick={() => onSelectService(svc)}
                className="group rounded-2xl bg-white border border-[#E5E7EB] hover:border-[#1C1C1C] overflow-hidden flex flex-col justify-between transition-colors cursor-pointer shadow-2xs"
              >
                <div>
                  <div className="aspect-[16/10] w-full bg-[#F8F9FA] overflow-hidden">
                    <img
                      src={svc.image}
                      alt={svc.title}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                    />
                  </div>
                  <div className="p-5">
                    <div className="flex items-center justify-between gap-2 text-xs mb-1.5">
                      <span className="font-medium text-[#596378]">{svc.category}</span>
                      <span className="font-bold text-[#1C1C1C]">{svc.price}</span>
                    </div>
                    <h3 className="text-lg font-bold text-[#1C1C1C]">{svc.title}</h3>
                    <p className="text-xs text-[#4B5563] mt-1.5 leading-relaxed line-clamp-2">
                      {svc.tagline}
                    </p>
                  </div>
                </div>

                <div className="px-5 pb-4 pt-2 border-t border-[#F3F4F6] flex items-center justify-between text-xs font-semibold text-[#1C1C1C]">
                  <span className="text-[#596378] font-normal">{svc.turnaround}</span>
                  <span className="inline-flex items-center gap-1 group-hover:translate-x-0.5 transition-transform">
                    View details <ArrowRight className="w-3.5 h-3.5" />
                  </span>
                </div>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* ═══════════════════════════════════════════════════════════════════════
          5. QUICKPRESS PLUS — LIGHT WARM CHAMPAGNE CANVAS (NO BLACK BG, ONLY BLACK TEXT)
      ═══════════════════════════════════════════════════════════════════════ */}
      <section
        id="plus"
        className="py-20 sm:py-24 bg-gradient-to-b from-[#FFFDF7] to-[#FEF6E4] border-y border-[#F3E2B8]"
      >
        <div className="max-w-5xl mx-auto px-4 sm:px-6 text-center">
          <span className="text-xs font-bold tracking-[0.2em] uppercase text-[#9A6B16] block mb-2">
            QUICKPRESS PLUS
          </span>
          <h2 className="text-3xl sm:text-5xl font-bold tracking-[-0.03em] text-[#1C1C1C]">
            Save on every pickup &amp; delivery
          </h2>
          <p className="text-sm sm:text-base text-[#4B5563] max-w-2xl mx-auto mt-3">
            Straightforward distance-based free delivery benefits across vetted partner stores.
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 mt-10 text-left">
            <div className="p-7 rounded-2xl bg-white border border-[#E5C787] shadow-xs">
              <span className="text-xs font-bold uppercase tracking-wider text-[#9A6B16] block mb-2">
                WITHIN {plusRules.maxBaseKm} KM STORES
              </span>
              <h3 className="text-2xl sm:text-3xl font-bold text-[#1C1C1C]">
                ₹0 Delivery at ₹{plusRules.mov5km}+
              </h3>
              <p className="text-xs sm:text-sm text-[#4B5563] mt-2 leading-relaxed">
                Enjoy free round-trip doorstep pickup &amp; return on orders ₹{plusRules.mov5km} and above within {plusRules.maxBaseKm} km.
              </p>
            </div>

            <div className="p-7 rounded-2xl bg-white border border-[#E5C787] shadow-xs">
              <span className="text-xs font-bold uppercase tracking-wider text-[#9A6B16] block mb-2">
                {plusRules.maxBaseKm} – {plusRules.maxExtKm} KM RADIUS
              </span>
              <h3 className="text-2xl sm:text-3xl font-bold text-[#1C1C1C]">
                Free Delivery at ₹{plusRules.mov8km}+
              </h3>
              <p className="text-xs sm:text-sm text-[#4B5563] mt-2 leading-relaxed">
                Specialty dry cleaners up to {plusRules.maxExtKm} km deliver free at ₹{plusRules.mov8km}+, with Elite plans up to {plusRules.eliteCap} orders/month.
              </p>
            </div>
          </div>

          <div className="mt-8">
            <button
              type="button"
              onClick={() => handleGetStartedRedirect()}
              className="px-6 py-3 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] text-white font-semibold text-sm transition-colors cursor-pointer"
            >
              Join QuickPress Plus in App
            </button>
          </div>
        </div>
      </section>

      {/* ═══════════════════════════════════════════════════════════════════════
          6. ZOMATO "ETERNAL"-STYLE 3-APP ECOSYSTEM (#FFFFFF)
      ═══════════════════════════════════════════════════════════════════════ */}
      <section id="ecosystem" className="py-20 sm:py-24 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto mb-14">
            <div className="flex items-center justify-center gap-4 mb-3">
              <span className="h-px w-10 bg-[#D1D5DB]" />
              <span className="text-xs font-semibold tracking-[0.2em] uppercase text-[#596378]">
                QUICKPRESS ECOSYSTEM
              </span>
              <span className="h-px w-10 bg-[#D1D5DB]" />
            </div>
            <h2 className="text-3xl sm:text-5xl font-bold tracking-[-0.03em] text-[#1C1C1C]">
              One network. Three dedicated apps.
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <motion.div
              whileHover={{ y: -4 }}
              className="rounded-3xl p-7 bg-gradient-to-b from-[#ECFDF5] to-[#F7FEFA] border-2 border-[#BBF7D0] flex flex-col justify-between"
            >
              <div>
                <img
                  src={customerLogo}
                  alt="QuickPress Customer"
                  className="w-20 h-20 rounded-2xl object-cover border border-white shadow-xs mb-5"
                />
                <h3 className="text-2xl font-bold text-[#1C1C1C]">Customer App</h3>
                <p className="text-sm text-[#4B5563] mt-2 leading-relaxed">
                  Browse local partner hubs, schedule 15-min pickup, track Captains live &amp; get GST invoices.
                </p>
              </div>
              <a
                href="/apks/QuickPress-Customer.apk"
                download
                className="mt-7 inline-flex items-center gap-1.5 text-sm font-bold text-[#1C1C1C] hover:underline"
              >
                Download Customer APK <ArrowRight className="w-4 h-4" />
              </a>
            </motion.div>

            <motion.div
              whileHover={{ y: -4 }}
              className="rounded-3xl p-7 bg-gradient-to-b from-[#EFF6FF] to-[#F8FAFF] border-2 border-[#BFDBFE] flex flex-col justify-between"
            >
              <div>
                <img
                  src={partnerLogo}
                  alt="QuickPress Partner"
                  className="w-20 h-20 rounded-2xl object-cover border border-white shadow-xs mb-5"
                />
                <h3 className="text-2xl font-bold text-[#1C1C1C]">Partner App</h3>
                <p className="text-sm text-[#4B5563] mt-2 leading-relaxed">
                  Accept orders, manage service rate cards, complete KYC &amp; track weekly bank settlements.
                </p>
              </div>
              <div className="mt-7 flex items-center gap-4">
                <a
                  href="/apks/QuickPress-Partner.apk"
                  download
                  className="inline-flex items-center gap-1.5 text-sm font-bold text-[#1C1C1C] hover:underline"
                >
                  Download APK <ArrowRight className="w-4 h-4" />
                </a>
                <button
                  type="button"
                  onClick={() => onOpenModal("partner")}
                  className="text-xs font-semibold px-3.5 py-1.5 rounded-lg bg-[#1C1C1C] text-white cursor-pointer hover:bg-[#333333]"
                >
                  Register Store
                </button>
              </div>
            </motion.div>

            <motion.div
              whileHover={{ y: -4 }}
              className="rounded-3xl p-7 bg-gradient-to-b from-[#FFF9E5] to-[#FFFDF5] border-2 border-[#FAECBD] flex flex-col justify-between"
            >
              <div>
                <img
                  src={captainLogo}
                  alt="QuickPress Captain"
                  className="w-20 h-20 rounded-2xl object-cover border border-white shadow-xs mb-5"
                />
                <h3 className="text-2xl font-bold text-[#1C1C1C]">Captain App</h3>
                <p className="text-sm text-[#4B5563] mt-2 leading-relaxed">
                  Keep 100% of every round-trip fare &amp; customer tips with instant in-app wallet payouts.
                </p>
              </div>
              <a
                href="/apks/QuickPress-Captain.apk"
                download
                className="mt-7 inline-flex items-center gap-1.5 text-sm font-bold text-[#1C1C1C] hover:underline"
              >
                Download Captain APK <ArrowRight className="w-4 h-4" />
              </a>
            </motion.div>
          </div>
        </div>
      </section>

      {/* ═══════════════════════════════════════════════════════════════════════
          7. CLEAN CUSTOMER TESTIMONIALS STRIP & FAQS (#F8F9FA)
      ═══════════════════════════════════════════════════════════════════════ */}
      <section className="py-20 bg-[#F8F9FA] border-y border-[#E5E7EB] overflow-hidden">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mb-10 text-center">
          <h2 className="text-3xl sm:text-4xl font-bold tracking-[-0.03em] text-[#1C1C1C]">
            Trusted across Kasganj neighborhoods
          </h2>
        </div>

        <div className="z-marquee-wrap z-marquee-fade">
          <div className="z-marquee-track gap-5">
            {[...REVIEWS, ...REVIEWS].map((r, idx) => (
              <div
                key={`rev-${idx}`}
                className="w-[320px] sm:w-[360px] shrink-0 rounded-2xl bg-white border border-[#E5E7EB] p-6"
              >
                <div className="flex items-center gap-1 mb-3 text-[#05AC5F]">
                  {[1, 2, 3, 4, 5].map((s) => (
                    <Star key={s} className="w-3.5 h-3.5 fill-[#05AC5F]" />
                  ))}
                </div>
                <p className="text-sm text-[#374151] leading-relaxed">&ldquo;{r.quote}&rdquo;</p>
                <div className="mt-4 pt-3 border-t border-[#F3F4F6]">
                  <p className="text-xs font-bold text-[#1C1C1C]">{r.name}</p>
                  <p className="text-[11px] text-[#6B7280]">{r.area}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="faqs" className="py-20 bg-white">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
          <h2 className="text-3xl sm:text-4xl font-bold tracking-[-0.03em] text-[#1C1C1C] text-center mb-10">
            Frequently Asked Questions
          </h2>
          <div className="space-y-3">
            {FAQS.map((faq, idx) => {
              const isOpen = openFaqIdx === idx;
              return (
                <div key={faq.q} className="rounded-xl border border-[#E5E7EB] bg-white">
                  <button
                    type="button"
                    onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                    className="w-full px-5 py-4 flex items-center justify-between gap-4 text-left cursor-pointer"
                  >
                    <span className="text-sm sm:text-base font-semibold text-[#1C1C1C]">{faq.q}</span>
                    <ChevronDown
                      className={`w-5 h-5 text-[#4B5563] shrink-0 transition-transform duration-200 ${
                        isOpen ? "rotate-180" : ""
                      }`}
                    />
                  </button>
                  <AnimatePresence initial={false}>
                    {isOpen && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: "auto", opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.2 }}
                        className="overflow-hidden"
                      >
                        <p className="px-5 pb-5 text-xs sm:text-sm text-[#4B5563] leading-relaxed">{faq.a}</p>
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
          8. ZOMATO QR PHONE DOWNLOAD BANNER (Clean Light Card + Real qrcode.react)
      ═══════════════════════════════════════════════════════════════════════ */}
      <section className="py-14 sm:py-20 px-4 sm:px-6 lg:px-8 bg-white">
        <div className="max-w-6xl mx-auto rounded-[32px] bg-[#F8FAFC] border border-[#E5E7EB] p-8 sm:p-12 lg:p-14">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
            <div className="lg:col-span-7 space-y-5 text-left">
              <h2 className="text-3xl sm:text-5xl font-bold tracking-[-0.03em] text-[#1C1C1C] leading-[1.08]">
                Download the app now!
              </h2>
              <p className="text-sm sm:text-base text-[#4B5563] max-w-lg">
                Schedule doorstep laundry pickups, apply QuickPress Plus free delivery, and view GST invoices on your phone.
              </p>

              <form onSubmit={handleSendAppLinks} className="flex flex-col sm:flex-row gap-2.5 max-w-md pt-1">
                <div className="relative flex-1">
                  <Mail className="w-4 h-4 text-[#6B7280] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    value={emailInput}
                    onChange={(e) => setEmailInput(e.target.value)}
                    placeholder="Enter email for direct app link"
                    className="w-full pl-10 pr-3 py-3 rounded-xl bg-white border border-[#D1D5DB] focus:border-[#1C1C1C] focus:outline-none text-sm text-[#1C1C1C]"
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
              {emailSuccessMsg && <p className="text-xs font-semibold text-[#048A4C]">{emailSuccessMsg}</p>}

              <div className="flex flex-wrap gap-3 pt-1">
                <a
                  href={APK_CUSTOMER_DOWNLOAD_URL}
                  download
                  className="inline-flex items-center gap-2.5 px-4 py-2.5 rounded-xl bg-white border border-[#D1D5DB] hover:border-[#1C1C1C] text-[#1C1C1C] transition-colors"
                >
                  <IconGooglePlay className="w-5 h-5 text-[#05AC5F]" />
                  <div className="leading-tight">
                    <span className="text-[9px] uppercase tracking-wider text-[#6B7280] block">Android APK</span>
                    <span className="text-xs font-bold block">Direct Download</span>
                  </div>
                </a>
                <button
                  type="button"
                  onClick={() => handleGetStartedRedirect()}
                  className="inline-flex items-center gap-2.5 px-4 py-2.5 rounded-xl bg-white border border-[#D1D5DB] hover:border-[#1C1C1C] text-[#1C1C1C] transition-colors cursor-pointer"
                >
                  <IconApple className="w-5 h-5 text-[#1C1C1C]" />
                  <div className="leading-tight text-left">
                    <span className="text-[9px] uppercase tracking-wider text-[#6B7280] block">iOS App Store</span>
                    <span className="text-xs font-bold block">Launch QuickPress</span>
                  </div>
                </button>
              </div>
            </div>

            {/* Cropped White Phone Bezel with Scannable QRCodeSVG (No Black Background) */}
            <div className="lg:col-span-5 flex justify-center lg:justify-end">
              <div className="w-64 rounded-[36px] p-3 bg-[#E5E7EB] border border-[#D1D5DB] shadow-md">
                <div className="rounded-[26px] bg-white p-6 flex flex-col items-center text-center">
                  <div className="w-16 h-2.5 bg-[#E5E7EB] rounded-full mb-4" />
                  <p className="text-xs font-semibold text-[#1C1C1C] mb-4">
                    Scan the QR code to download the app
                  </p>
                  <div className="p-3 rounded-xl border border-[#E5E7EB] bg-white">
                    <QRCodeSVG value="https://withquickpress.com" size={140} fgColor="#1C1C1C" bgColor="#FFFFFF" />
                  </div>
                  <p className="text-[11px] font-medium text-[#596378] mt-3">withquickpress.com</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <AreaUnavailableModal
        isOpen={isUnavailableModalOpen}
        cityName={unavailableCityName || selectedLocation}
        onClose={() => setIsUnavailableModalOpen(false)}
        onSwitchToKasganj={() => {
          setSelectedLocation("Soron Gate & Central Market, Kasganj");
          setIsServiceAvailable(true);
          setIsUnavailableModalOpen(false);
          onShowToast("Switched back to Kasganj hub.");
        }}
        onShowToast={onShowToast}
      />
    </div>
  );
}

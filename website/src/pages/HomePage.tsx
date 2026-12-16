import React, { useState, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useAutoAnimate } from "@formkit/auto-animate/react";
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
  ShieldCheck,
  Shirt,
  Star,
  Mail,
  CheckCircle2,
} from "lucide-react";
import { apiUrl } from "@/utils/api";
import { PageType, ModalType, ServiceInfo } from "@/types";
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

const SERVICEABLE_LOCALITIES = [
  { name: "Soron Gate & Central Market, Kasganj", eta: "15-min pickup", available: true },
  { name: "Civil Lines & Laxmi Ganj, Kasganj", eta: "15-min pickup", available: true },
  { name: "Nadrai Gate & Circular Road, Kasganj", eta: "20-min pickup", available: true },
  { name: "Agra Road & Awas Vikas Colony, Kasganj", eta: "20-min pickup", available: true },
  { name: "Maroncha Processing Corridor, Kasganj", eta: "25-min pickup", available: true },
];

const EXPANSION_LOCALITIES = [
  { name: "Delhi NCR (Gurugram / Noida / Delhi)", eta: "Request Area", available: false },
  { name: "Agra (Taj Nagari & Dayalbagh)", eta: "Request Area", available: false },
  { name: "Aligarh (AMU & Centre Point)", eta: "Request Area", available: false },
  { name: "Lucknow (Gomti Nagar)", eta: "Request Area", available: false },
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
    a: "Click Partner With Us in the header or download the QuickPress Partner / Captain APKs directly below to complete store/rider KYC onboarding.",
  },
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
  const pageContainerRef = useRef<HTMLDivElement>(null);
  const [servicesGridRef] = useAutoAnimate<HTMLDivElement>({ duration: 240, easing: "ease-out" });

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

  // Smooth GSAP ScrollTrigger Reveals across Pronto sections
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
          onShowToast(ok ? `${placeName} is active for 15-min pickup.` : `${placeName} is opening soon.`);
        } finally {
          setIsDetectingLocation(false);
        }
      },
      () => {
        setIsDetectingLocation(false);
        onShowToast("Location access denied. Select an area from the list.");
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
      onShowToast(`Service area confirmed: ${loc.name}`);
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
    <div ref={pageContainerRef} className="bg-white text-[#0C0C0C]">
      {/* ═══════════════════════════════════════════════════════════════════════
          1. PRONTO 2-COLUMN ASYMMETRIC HERO (#FFFFFF — Zero Glow, Crisp Black Type)
      ═══════════════════════════════════════════════════════════════════════ */}
      <section className="pt-28 pb-14 sm:pt-32 sm:pb-20 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            {/* Left Column (Exact Pronto Flow) */}
            <div className="lg:col-span-7 space-y-6 text-left">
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

              {/* Area Picker + Express Redirect Link (Pronto Locality Pattern) */}
              <div className="relative max-w-xl">
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 p-2 rounded-2xl bg-[#F9FAFC] border border-[#DDE5ED]">
                  <button
                    type="button"
                    onClick={() => setIsLocationDropdownOpen((o) => !o)}
                    className="flex-1 flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-white border border-[#DDE5ED] hover:border-[#05AC5F] transition-colors cursor-pointer text-left min-w-0"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <MapPin className="w-4 h-4 shrink-0 text-[#05AC5F]" />
                      <span className="text-xs sm:text-sm font-medium text-[#0C0C0C] truncate">
                        {selectedLocation}
                      </span>
                    </span>
                    <ChevronDown className="w-4 h-4 text-[#666666] shrink-0" />
                  </button>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleDetectCurrentLocation}
                      disabled={isDetectingLocation}
                      className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-white hover:bg-[#F4F7F9] border border-[#DDE5ED] text-xs font-medium text-[#0C0C0C] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Crosshair className={`w-3.5 h-3.5 text-[#05AC5F] ${isDetectingLocation ? "animate-spin" : ""}`} />
                      <span>{isDetectingLocation ? "Locating..." : "Use GPS"}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        isServiceAvailable ? handleGetStartedRedirect() : setIsUnavailableModalOpen(true)
                      }
                      className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <span>{isServiceAvailable ? "Book Pickup" : "Request Area"}</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <AnimatePresence>
                  {isLocationDropdownOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: 6 }}
                      className="absolute left-0 right-0 mt-2 rounded-2xl bg-white border border-[#DDE5ED] shadow-xl p-2 z-50 max-h-72 overflow-y-auto"
                    >
                      <div className="px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-[#048A4C]">
                        Active Kasganj Zones
                      </div>
                      {SERVICEABLE_LOCALITIES.map((loc) => (
                        <button
                          key={loc.name}
                          type="button"
                          onClick={() => handleSelectLocality(loc)}
                          className="w-full flex items-center justify-between px-3 py-2 rounded-xl hover:bg-[#F9FAFC] text-left text-xs text-[#0C0C0C] transition-colors cursor-pointer"
                        >
                          <span className="truncate font-medium">{loc.name}</span>
                          <span className="text-[11px] text-[#05AC5F] font-semibold shrink-0 ml-2">{loc.eta}</span>
                        </button>
                      ))}
                      <div className="px-3 py-1.5 mt-1 text-[11px] font-bold uppercase tracking-wider text-[#666666] border-t border-[#DDE5ED]">
                        Upcoming Cities
                      </div>
                      {EXPANSION_LOCALITIES.map((loc) => (
                        <button
                          key={loc.name}
                          type="button"
                          onClick={() => handleSelectLocality(loc)}
                          className="w-full flex items-center justify-between px-3 py-2 rounded-xl hover:bg-[#F9FAFC] text-left text-xs text-[#666666] transition-colors cursor-pointer"
                        >
                          <span className="truncate">{loc.name}</span>
                          <span className="text-[11px] text-[#048A4C] shrink-0 ml-2">{loc.eta}</span>
                        </button>
                      ))}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              <button
                type="button"
                onClick={() => setIsUnavailableModalOpen(true)}
                className="text-sm font-semibold text-[#048A4C] hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                Request QuickPress in your locality <ArrowRight className="w-3.5 h-3.5" />
              </button>

              {/* Pronto App Badges + 5 Emerald Stars */}
              <div className="flex flex-wrap items-center gap-4 pt-1">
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

              {/* Flat LIVE IN City Pills (Pronto Pattern, Zero Glow) */}
              <div className="flex flex-wrap items-center gap-2 pt-2 text-xs">
                <span className="font-bold uppercase tracking-wider text-[#666666] mr-1">LIVE IN</span>
                {["Soron Gate", "Civil Lines", "Nadrai Gate", "Awas Vikas", "Maroncha"].map((zone) => (
                  <button
                    key={zone}
                    type="button"
                    onClick={() => {
                      setSelectedLocation(`${zone}, Kasganj`);
                      setIsServiceAvailable(true);
                    }}
                    className="px-3 py-1.5 rounded-full bg-[#F9FAFC] border border-[#DDE5ED] hover:border-[#05AC5F] text-[#0C0C0C] font-medium transition-colors cursor-pointer"
                  >
                    {zone}
                  </button>
                ))}
              </div>
            </div>

            {/* Right Column: Clean Editorial Photography Showcase on Soft Mint Frame */}
            <div className="lg:col-span-5">
              <div className="rounded-3xl bg-[#E8F5EE] border border-[#CDE7D8] p-4 sm:p-5">
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-2xl overflow-hidden bg-white border border-[#DDE5ED] aspect-[3/4] col-span-2 sm:col-span-1">
                    <img
                      src="/images/courier-real.png"
                      alt="QuickPress Captain doorstep pickup service"
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="space-y-3 col-span-2 sm:col-span-1">
                    <div className="rounded-2xl overflow-hidden bg-white border border-[#DDE5ED] aspect-[4/3]">
                      <img
                        src="/images/services/wash-fold.jpg"
                        alt="Folded clean household laundry"
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="rounded-2xl overflow-hidden bg-white border border-[#DDE5ED] aspect-[4/3]">
                      <img
                        src="/images/services/steam-iron.jpg"
                        alt="Crisp steam ironed office shirts"
                        className="w-full h-full object-cover"
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>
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
          3. PRONTO "WHY US?" BAND (#F9FAFC Surface + 3 Stat Cards)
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
              Predictable 15-minute pickup dispatch, transparent pricing, and vetted neighborhood partners.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {[
              { icon: Clock, value: "15", suffix: " Mins", label: "Express Doorstep Pickup Window" },
              { icon: Shirt, value: "24", suffix: " Hrs", label: "Standard Local Partner Delivery" },
              { icon: ShieldCheck, value: "100", suffix: "%", label: "OTP Bag Tagging & Live GPS" },
            ].map((stat) => {
              const Icon = stat.icon;
              return (
                <motion.div
                  key={stat.label}
                  whileHover={{ y: -4 }}
                  className="pronto-reveal rounded-3xl bg-white border border-[#DDE5ED] p-8 flex flex-col justify-between"
                >
                  <div className="w-12 h-12 rounded-full border border-[#DDE5ED] bg-[#F9FAFC] flex items-center justify-center mb-8">
                    <Icon className="w-5 h-5 text-[#048A4C]" strokeWidth={1.75} />
                  </div>
                  <div>
                    <div className="text-4xl sm:text-5xl font-bold tracking-tight text-[#0C0C0C]">
                      {stat.value}
                      <span className="text-[#05AC5F]">{stat.suffix}</span>
                    </div>
                    <p className="text-sm font-medium text-[#666666] mt-2">{stat.label}</p>
                  </div>
                </motion.div>
              );
            })}
          </div>
        </div>
      </section>

      {/* ═══════════════════════════════════════════════════════════════════════
          4. PRONTO "OUR SERVICES" SEARCHABLE UNIFORM PHOTO GRID (#FFFFFF)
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
          5. PRONTO "HOW IT WORKS" — LIGHT SURFACE + EMERALD CARDS (NO BLACK BG)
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

                  {/* Clean White Mobile Preview Card inside Emerald Frame (Pronto Signature) */}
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
          6. PRONTO DUAL-ROW COUNTER-SCROLLING TESTIMONIAL MARQUEE (#FFFFFF)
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
          7. QUICKPRESS PLUS BENEFITS & 3-APP ECOSYSTEM (#F9FAFC)
      ═══════════════════════════════════════════════════════════════════════ */}
      <section className="py-20 bg-[#F9FAFC] border-y border-[#DDE5ED]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-16">
          {/* QuickPress Plus Light Bar */}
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
                  Live distance-aware delivery benefits built directly into your Customer App cart.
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

          {/* 3-App Ecosystem */}
          <div>
            <div className="text-center max-w-xl mx-auto mb-10">
              <span className="text-xs font-bold tracking-[0.2em] uppercase text-[#048A4C] block mb-2">
                THREE APPS · ONE NETWORK
              </span>
              <h2 className="text-3xl sm:text-4xl font-bold tracking-[-0.03em] text-[#0C0C0C]">
                Download QuickPress apps
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {[
                {
                  title: "QuickPress Customer",
                  logo: customerLogo,
                  desc: "Compare local partner shops, schedule 15-min pickup & track orders live.",
                  href: "/apks/QuickPress-Customer.apk",
                  cta: "Customer APK",
                },
                {
                  title: "QuickPress Partner",
                  logo: partnerLogo,
                  desc: "Manage incoming laundry orders, custom service rates & weekly GST payouts.",
                  href: "/apks/QuickPress-Partner.apk",
                  cta: "Partner APK",
                },
                {
                  title: "QuickPress Captain",
                  logo: captainLogo,
                  desc: "Earn 100% of every round-trip fare & tips with 0% rider commission.",
                  href: "/apks/QuickPress-Captain.apk",
                  cta: "Captain APK",
                },
              ].map((app) => (
                <div
                  key={app.title}
                  className="pronto-reveal rounded-3xl bg-white border border-[#DDE5ED] hover:border-[#05AC5F] p-6 flex flex-col justify-between transition-colors"
                >
                  <div>
                    <img
                      src={app.logo}
                      alt={app.title}
                      className="w-16 h-16 rounded-2xl object-cover border border-[#DDE5ED] mb-4"
                    />
                    <h3 className="font-accent text-xl font-bold text-[#0C0C0C]">{app.title}</h3>
                    <p className="text-xs sm:text-sm text-[#666666] mt-1.5 leading-relaxed">{app.desc}</p>
                  </div>
                  <div className="mt-6 pt-4 border-t border-[#DDE5ED] flex items-center justify-between">
                    <a
                      href={app.href}
                      download
                      className="text-sm font-bold text-[#048A4C] hover:underline inline-flex items-center gap-1"
                    >
                      Download {app.cta} <ArrowRight className="w-4 h-4" />
                    </a>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ═══════════════════════════════════════════════════════════════════════
          8. PRONTO ACCORDION FAQS (#FFFFFF)
      ═══════════════════════════════════════════════════════════════════════ */}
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
          9. PRONTO SIGNATURE MINT CLOSING CTA CARD + QR PHONE (#FFFFFF Outer)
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

      <AreaUnavailableModal
        isOpen={isUnavailableModalOpen}
        cityName={unavailableCityName || selectedLocation}
        onClose={() => setIsUnavailableModalOpen(false)}
        onSwitchToKasganj={() => {
          setSelectedLocation("Soron Gate & Central Market, Kasganj");
          setIsServiceAvailable(true);
          setIsUnavailableModalOpen(false);
          onShowToast("Switched back to live Kasganj hub.");
        }}
        onShowToast={onShowToast}
      />
    </div>
  );
}

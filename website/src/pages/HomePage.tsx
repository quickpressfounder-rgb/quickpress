import React, { useState, useEffect, useRef } from "react";
import { motion, useScroll, useTransform, AnimatePresence } from "framer-motion";
import {
  MapPin,
  Crosshair,
  ChevronDown,
  Search,
  ArrowRight,
  Sparkles,
  ShieldCheck,
  Clock,
  Tag,
  Receipt,
  Crown,
  Truck,
  CheckCircle2,
  Mail,
  Smartphone,
  Star,
} from "lucide-react";
import { apiUrl } from "@/utils/api";
import { PageType, ModalType, ServiceInfo } from "@/types";
import { IPhone15OrderTracking } from "@/components/IPhone15OrderTracking";
import { AreaUnavailableModal } from "@/components/AreaUnavailableModal";
import {
  DioramaWashFold,
  DioramaWashIron,
  DioramaDryClean,
  DioramaSteamPress,
  DioramaShoeSpa,
  DioramaBlankets,
  DioramaCurtains,
  DioramaExpressPickup,
  GoldPlusCrown3D,
  QuickPressQrCodeSvg,
} from "@/components/IsometricServiceIcons";
import { IconApple, IconGooglePlay } from "@/components/Icons";
import { handleGetStartedRedirect } from "@/utils/storeRedirect";
import { APK_CUSTOMER_DOWNLOAD_URL } from "@/utils/mobileAppRedirect";
import customerLogo from "@/assets/quickpress-customer-logo.jpg";
import partnerLogo from "@/assets/quickpress-partner-blue.png";
import captainLogo from "@/assets/quickpress-captain-logo.jpg";

// ─── Service Catalog with 3D Isometric Diorama Mapping ───
const DEFAULT_SERVICES: (ServiceInfo & { key: string })[] = [
  {
    key: "wash-fold",
    id: "wash-fold",
    title: "Wash & Fold",
    category: "Daily Garment Care",
    tagline: "Everyday garments washed, tumbled dry, folded & tagged in separate sealed bags.",
    desc: "OTP-verified pickup, separate bag tagging to prevent mix-ups, gentle tumble drying, and neat folding by vetted local laundromat partners. 24-hour standard delivery.",
    price: "From ₹69 / kg",
    turnaround: "24 Hours Standard",
    features: [
      "Separate bag tagging for zero mix-up",
      "Vetted & verified local laundromat partners",
      "Color-safe cycles & clean sealed fold",
      "OTP-verified doorstep pickup & delivery",
    ],
    accentColor: "#1E5EFF",
    bgLight: "#EFF6FF",
  },
  {
    key: "wash-iron",
    id: "wash-iron",
    title: "Wash & Steam Iron",
    category: "Daily Office Wear",
    tagline: "Complete wash followed by crisp steam pressing on hangers or folded packs.",
    desc: "Ideal for daily shirts, trousers, kurtas, and uniforms — washed and crisp steam-ironed for ready-to-wear convenience.",
    price: "From ₹99 / kg",
    turnaround: "24 Hours Standard",
    features: [
      "Gentle wash & crisp steam ironing",
      "Hanger or flat-fold packaging choice",
      "Live GPS captain tracking",
      "Transparent digital GST invoice",
    ],
    accentColor: "#05AC5F",
    bgLight: "#ECFDF5",
  },
  {
    key: "dry-clean",
    id: "dry-clean",
    title: "Specialty Dry Clean",
    category: "Delicate & Formal Wear",
    tagline: "Care-tag dry cleaning for suits, blazers, silk sarees, woolens & occasion wear.",
    desc: "Handled exclusively by vetted dry-clean partner shops with stain pre-spotting, delicate cycle protection, and breathable garment covers.",
    price: "From ₹149 / pc",
    turnaround: "24–48 Hours",
    features: [
      "Garment care-label inspection",
      "Blazers, lehengas, silk sarees & coats",
      "Steam finishing & protective cover",
      "Full order itemization & OTP handover",
    ],
    accentColor: "#1E3A8A",
    bgLight: "#EFF6FF",
  },
  {
    key: "steam-press",
    id: "steam-press",
    title: "Crisp Steam Press",
    category: "Wrinkle-Free Ironing",
    tagline: "High-precision fabric-safe steam ironing for already clean wardrobe items.",
    desc: "Sharp creases removed swiftly using regulated temperature steam pressing without scorching delicate fabrics.",
    price: "From ₹19 / pc",
    turnaround: "Within 24 Hours",
    features: [
      "Regulated temperature steam press",
      "Zero shine marks on dark fabrics",
      "Doorstep bag pickup & drop",
      "Fast 15-min express pickup dispatch",
    ],
    accentColor: "#0284C7",
    bgLight: "#F0F9FF",
  },
  {
    key: "shoe-care",
    id: "shoe-care",
    title: "Shoe Spa & Care",
    category: "Footwear Restoration",
    tagline: "Multi-stage brush cleaning, midsole whitening & deodorizing for sneakers and formals.",
    desc: "Canvas, suede, leather, and mesh footwear restored carefully by dedicated partner shops without machine tumbling damage.",
    price: "From ₹299 / pair",
    turnaround: "48 Hours",
    features: [
      "Midsole stain & scuff treatment",
      "Material-matched gentle brushing",
      "Shape insert stuffing during drying",
      "Deodorized & wrapped pair return",
    ],
    accentColor: "#1E5EFF",
    bgLight: "#EFF6FF",
  },
  {
    key: "blankets",
    id: "blankets",
    title: "Blankets & Quilts",
    category: "Heavy Bedding Care",
    tagline: "High-capacity wash & thorough sun/tumble drying for razais, comforters & duvets.",
    desc: "Clean high-volume washing & drying at vetted local laundry hubs so bulky winter quilts come back fresh and fluff-restored.",
    price: "From ₹199 / pc",
    turnaround: "24–48 Hours",
    features: [
      "Full-load capacity partner drums",
      "Moisture-free sealed storage wrap",
      "Doorstep heavy-bag pickup by Captain",
      "Separate customer batch tagging",
    ],
    accentColor: "#D97706",
    bgLight: "#FFFBEB",
  },
  {
    key: "curtains",
    id: "curtains",
    title: "Curtains & Drapes",
    category: "Home Textiles",
    tagline: "Dust extraction, gentle wash & pleat-safe steam finishing for home curtains.",
    desc: "Bring brightness back to living-room drapes and sheer curtains with measured wash care and neat bundle folding.",
    price: "From ₹99 / panel",
    turnaround: "24–48 Hours",
    features: [
      "Pleat & grommet protection",
      "Dust & smoke odor removal",
      "Neat panel-wise labeled folds",
      "Pickup & drop scheduled at your slot",
    ],
    accentColor: "#6366F1",
    bgLight: "#EEF2FF",
  },
  {
    key: "express-pickup",
    id: "express-pickup",
    title: "15-Min Express Pickup",
    category: "Priority Dispatch",
    tagline: "Priority Captain dispatch reaches your doorstep in ~15 minutes for urgent orders.",
    desc: "Fastest doorstep bag pickup & live GPS captain tracking when you want garments off to the laundromat immediately.",
    price: "+₹40 Express Pickup",
    turnaround: "24h Processing Delivery",
    features: [
      "Priority Captain assignment in ~15 mins",
      "Live interactive GPS arrival tracking",
      "Instant OTP bag tagging at door",
      "24-hour standard partner turnaround",
    ],
    accentColor: "#05AC5F",
    bgLight: "#ECFDF5",
  },
];

function renderServiceDiorama(serviceId: string) {
  const id = serviceId.toLowerCase();
  if (id.includes("iron") && id.includes("wash")) return <DioramaWashIron className="w-24 h-24 sm:w-28 sm:h-28" />;
  if (id.includes("dry")) return <DioramaDryClean className="w-24 h-24 sm:w-28 sm:h-28" />;
  if (id.includes("steam") || id.includes("press")) return <DioramaSteamPress className="w-24 h-24 sm:w-28 sm:h-28" />;
  if (id.includes("shoe") || id.includes("sneaker")) return <DioramaShoeSpa className="w-24 h-24 sm:w-28 sm:h-28" />;
  if (id.includes("blanket") || id.includes("quilt")) return <DioramaBlankets className="w-24 h-24 sm:w-28 sm:h-28" />;
  if (id.includes("curtain") || id.includes("drape")) return <DioramaCurtains className="w-24 h-24 sm:w-28 sm:h-28" />;
  if (id.includes("express")) return <DioramaExpressPickup className="w-24 h-24 sm:w-28 sm:h-28" />;
  return <DioramaWashFold className="w-24 h-24 sm:w-28 sm:h-28" />;
}

// Live Serviceable + Expansion Localities
const SERVICEABLE_LOCALITIES = [
  { name: "Soron Gate & Central Market, Kasganj", places: "6 Partner Hubs", eta: "15-min pickup", available: true },
  { name: "Civil Lines & Laxmi Ganj, Kasganj", places: "5 Partner Hubs", eta: "15-min pickup", available: true },
  { name: "Nadrai Gate & Circular Road, Kasganj", places: "4 Partner Hubs", eta: "20-min pickup", available: true },
  { name: "Agra Road & Awas Vikas Colony, Kasganj", places: "4 Partner Hubs", eta: "20-min pickup", available: true },
  { name: "Maroncha Processing Corridor, Kasganj", places: "3 Partner Hubs", eta: "25-min pickup", available: true },
];

const EXPANSION_LOCALITIES = [
  { name: "Delhi NCR (Gurugram / Noida / Delhi)", places: "Opening Soon", eta: "Waitlist", available: false },
  { name: "Agra (Taj Nagari & Dayalbagh)", places: "Opening Soon", eta: "Waitlist", available: false },
  { name: "Aligarh (AMU & Centre Point)", places: "Opening Soon", eta: "Waitlist", available: false },
  { name: "Bareilly (Civil Lines)", places: "Opening Soon", eta: "Waitlist", available: false },
  { name: "Lucknow (Gomti Nagar)", places: "Opening Soon", eta: "Waitlist", available: false },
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

const REVIEWS_ROW_1 = [
  {
    name: "Raghavendra Chauhan",
    area: "Civil Lines, Kasganj",
    rating: "5.0",
    quote: "Ordered Wash & Steam Iron at 9 AM — Captain picked up within 15 minutes and delivered neatly packed next morning.",
  },
  {
    name: "Priya Maheshwari",
    area: "Soron Gate, Kasganj",
    rating: "5.0",
    quote: "Separate OTP bag tagging gave me total peace of mind for my silk sarees. Zero mix-ups and exact transparent billing.",
  },
  {
    name: "Ankit Gupta",
    area: "Awas Vikas Colony",
    rating: "4.9",
    quote: "QuickPress Plus pays for itself in 2 orders. Free pickup & delivery above ₹249 makes weekly laundry effortless.",
  },
  {
    name: "Sneha Varshney",
    area: "Nadrai Gate",
    rating: "5.0",
    quote: "Crisp steam pressing on office shirts and instant WhatsApp/app tracking from pickup to return.",
  },
];

const REVIEWS_ROW_2 = [
  {
    name: "Mohit Dixit",
    area: "Laxmi Ganj, Kasganj",
    rating: "5.0",
    quote: "Shoe Spa revived my white sneakers better than expected. Clean pricing with digital tax invoice right in the app.",
  },
  {
    name: "Pooja Kulshrestha",
    area: "Circular Road",
    rating: "4.9",
    quote: "No need to bargain or chase local dhobi timings anymore. 15-min pickup slot actually arrives on time.",
  },
  {
    name: "Harshvardhan Tomar",
    area: "Agra Road",
    rating: "5.0",
    quote: "Our partner shop gets steady daily orders through QuickPress Partner with automated weekly settlements.",
  },
  {
    name: "Deepak Yadav",
    area: "QuickPress Captain Fleet",
    rating: "5.0",
    quote: "0% commission on rides means 100% fare comes to us. Clear pickup & return route inside one app.",
  },
];

const FAQS = [
  {
    q: "How does QuickPress's 15-Min Express Pickup work?",
    a: "When you choose Express Pickup or an immediate slot inside the Customer App, a nearby QuickPress Captain is dispatched to reach your doorstep in ~15 minutes. Garments are handed over with OTP verification and processed by your chosen local laundromat partner for 24-hour standard delivery.",
  },
  {
    q: "Who cleans my clothes — is QuickPress a marketplace?",
    a: "Yes. QuickPress is a hyper-local garment care marketplace operated by QUICKPRESS TECHNOLOGIES PRIVATE LIMITED. We connect customers with vetted & verified local laundromat partners while handling digital booking, OTP bag tagging, live GPS Captain pickup/delivery, and tax-compliant invoices.",
  },
  {
    q: "How do you prevent garment mix-ups between customers?",
    a: "Every order is sealed and tagged at pickup with a unique customer order code and verified via pickup & handover OTPs, so your clothes stay batched separately throughout processing.",
  },
  {
    q: "How does QuickPress Plus free delivery work (5 km vs 8 km)?",
    a: "QuickPress Plus members enjoy ₹0 delivery on ₹249+ orders from partner stores within 5 km, and ₹0 delivery on ₹399+ orders for extended 5–8 km stores (subject to monthly plan fair-use limits shown in the app).",
  },
  {
    q: "Do I get a transparent GST tax invoice?",
    a: "Yes. Registered GST laundromat partners reflect item GST (18% under SAC 9997) while unregistered local partners show 0% item GST with zero surprise markup. Platform & delivery fees include itemized 18% GST invoices downloadable in-app.",
  },
  {
    q: "How can laundromats or delivery Captains join QuickPress?",
    a: "Click 'Partner With Us' or download QuickPress Partner / QuickPress Captain APKs directly from this page to complete onboarding, PAN/KYC verification, and go live.",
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
  const heroRef = useRef<HTMLDivElement>(null);
  const plusRef = useRef<HTMLDivElement>(null);

  const { scrollYProgress: heroScroll } = useScroll({
    target: heroRef,
    offset: ["start start", "end start"],
  });
  const phoneParallaxY = useTransform(heroScroll, [0, 1], [0, -56]);
  const badgeFloatY = useTransform(heroScroll, [0, 1], [0, 40]);

  const { scrollYProgress: plusScroll } = useScroll({
    target: plusRef,
    offset: ["start end", "end start"],
  });
  const coinLeftY = useTransform(plusScroll, [0, 1], [48, -56]);
  const coinRightY = useTransform(plusScroll, [0, 1], [-44, 52]);

  // Live API states
  const [liveServices, setLiveServices] = useState<(ServiceInfo & { key: string })[]>(DEFAULT_SERVICES);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedLocation, setSelectedLocation] = useState("Soron Gate & Central Market, Kasganj");
  const [isServiceAvailable, setIsServiceAvailable] = useState(true);
  const [isLocationDropdownOpen, setIsLocationDropdownOpen] = useState(false);
  const [isDetectingLocation, setIsDetectingLocation] = useState(false);
  const [unavailableCityName, setUnavailableCityName] = useState("");
  const [isUnavailableModalOpen, setIsUnavailableModalOpen] = useState(false);
  const [activeFeaturePreview, setActiveFeaturePreview] = useState<number>(0);
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);
  const [emailInput, setEmailInput] = useState("");
  const [isSubmittingEmail, setIsSubmittingEmail] = useState(false);
  const [emailSuccessMsg, setEmailSuccessMsg] = useState("");

  // Dynamic Option A rules synced from backend
  const [plusRules, setPlusRules] = useState({
    mov5km: 249,
    maxBaseKm: 5,
    mov8km: 399,
    maxExtKm: 8,
    eliteCap: 50,
  });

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
            key: item.id || fallback?.key || `svc-${idx}`,
            id: item.id || fallback?.id || `svc-${idx}`,
            title: item.name || fallback?.title || "Garment Care",
            category: item.category || fallback?.category || "Daily Care",
            tagline: item.tagline || fallback?.tagline || "Handled by vetted local laundromat partners.",
            desc: item.description || fallback?.desc || "OTP-verified pickup, separate bag tagging & 24h delivery.",
            price: typeof item.price === "number" ? `From ₹${item.price}` : (item.price || fallback?.price || "From ₹49"),
            turnaround: item.turnaround || fallback?.turnaround || "24 Hours",
            features:
              Array.isArray(item.features) && item.features.length > 0
                ? item.features
                : fallback?.features || ["Separate bag tagging", "OTP handover", "Digital tax invoice"],
            accentColor: fallback?.accentColor || "#1E5EFF",
            bgLight: fallback?.bgLight || "#EFF6FF",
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
          onShowToast(
            ok
              ? `GPS verified: ${placeName} is active for 15-min pickup!`
              : `${placeName} is not live yet. Join waitlist!`
          );
        } finally {
          setIsDetectingLocation(false);
        }
      },
      () => {
        setIsDetectingLocation(false);
        onShowToast("Location permission denied. Pick an area from the dropdown.");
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
    onShowToast(`App download links sent to ${clean}!`);
    setIsSubmittingEmail(false);
  };

  const FEATURE_TILES = [
    { icon: Clock, title: "15-Min Pickup", sub: "Express Captain arrival", accent: "text-[#05AC5F] bg-[#ECFDF5]" },
    { icon: Tag, title: "Separate Bag Tag", sub: "Zero mix-up batching", accent: "text-[#1E5EFF] bg-[#EFF6FF]" },
    { icon: ShieldCheck, title: "OTP Handover", sub: "Verified at door & hub", accent: "text-[#048A4C] bg-[#ECFDF5]" },
    { icon: Truck, title: "Live Captain GPS", sub: "Real-time arrival radar", accent: "text-[#0284C7] bg-[#F0F9FF]" },
    { icon: Sparkles, title: "Crisp Steam Finish", sub: "Wrinkle-free packaging", accent: "text-[#6366F1] bg-[#EEF2FF]" },
    { icon: Receipt, title: "GST Tax Invoice", sub: "Instant digital bills", accent: "text-[#0F172A] bg-[#F1F5F9]" },
    { icon: Crown, title: "Plus Free Delivery", sub: `₹0 @ ₹${plusRules.mov5km}+`, accent: "text-[#B45309] bg-[#FEF3C7]" },
    { icon: CheckCircle2, title: "Vetted Partners", sub: "Verified local shops", accent: "text-[#05AC5F] bg-[#ECFDF5]" },
  ];

  return (
    <div className="bg-white text-[#0C0C0C] selection:bg-[#05AC5F]/20 selection:text-[#048A4C]">
      {/* ═══════════════════════════════════════════════════════════════════════
          BAND 1: ZOMATO DARK CINEMATIC HERO + PRONTO ASYMMETRIC PRECISION
      ═══════════════════════════════════════════════════════════════════════ */}
      <section
        ref={heroRef}
        className="relative min-h-[100dvh] pt-28 pb-24 lg:pb-32 bg-[#080C16] text-white overflow-hidden flex items-center"
      >
        {/* Atmospheric Radial Orbs + Pronto Dot-Grid Overlay */}
        <div className="absolute inset-0 qp-dot-grid-dark qp-dot-mask-hero pointer-events-none" />
        <div
          className="absolute -top-40 -left-32 w-[560px] h-[560px] rounded-full blur-[120px] opacity-35 pointer-events-none"
          style={{ background: "radial-gradient(circle, #1E5EFF 0%, transparent 70%)" }}
        />
        <div
          className="absolute -bottom-36 right-0 w-[520px] h-[520px] rounded-full blur-[120px] opacity-25 pointer-events-none"
          style={{ background: "radial-gradient(circle, #05AC5F 0%, transparent 70%)" }}
        />

        <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 w-full">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-8 items-center">
            {/* Left Column: Typography, Serviceability Bar & Store CTAs */}
            <div className="lg:col-span-7 space-y-6 sm:space-y-7 text-left">
              <motion.div
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.45 }}
                className="inline-flex items-center gap-2.5 px-4 py-1.5 rounded-full bg-white/8 border border-white/15 backdrop-blur-md text-xs sm:text-[13px] font-medium text-emerald-300"
              >
                <span className="relative flex h-2.5 w-2.5">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#05AC5F] opacity-75" />
                  <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#05AC5F]" />
                </span>
                <span>Kasganj Live · Vetted Local Laundromat Partners</span>
              </motion.div>

              <motion.h1
                initial={{ opacity: 0, y: 22 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.55, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
                className="text-4xl sm:text-5xl lg:text-[64px] font-bold tracking-[-0.04em] leading-[1.05] text-white"
              >
                Garment Care.
                <br />
                <span className="text-transparent bg-clip-text bg-gradient-to-r from-[#60A5FA] via-[#34D399] to-[#05AC5F]">
                  Picked Up in 15 Mins.
                </span>
              </motion.h1>

              <motion.p
                initial={{ opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.5, delay: 0.16 }}
                className="text-base sm:text-lg text-slate-300 max-w-xl leading-relaxed font-normal"
              >
                OTP-verified doorstep pickup, separate bag tagging at vetted neighborhood laundromats, and crisp 24-hour standard delivery — tracked live from door to door.
              </motion.p>

              {/* Live Locality & GPS Selector */}
              <motion.div
                initial={{ opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.5, delay: 0.22 }}
                className="relative max-w-xl"
              >
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 p-2 rounded-2xl bg-white/10 backdrop-blur-xl border border-white/15 shadow-2xl">
                  <button
                    type="button"
                    onClick={() => setIsLocationDropdownOpen((o) => !o)}
                    className="flex-1 flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 transition-colors cursor-pointer text-left min-w-0"
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <MapPin className={`w-4 h-4 shrink-0 ${isServiceAvailable ? "text-[#05AC5F]" : "text-amber-400"}`} />
                      <span className="text-xs sm:text-sm font-medium text-white truncate">{selectedLocation}</span>
                    </span>
                    <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                  </button>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleDetectCurrentLocation}
                      disabled={isDetectingLocation}
                      className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-slate-200 transition-colors cursor-pointer whitespace-nowrap"
                      title="Detect GPS Location"
                    >
                      <Crosshair className={`w-3.5 h-3.5 text-[#60A5FA] ${isDetectingLocation ? "animate-spin" : ""}`} />
                      <span>{isDetectingLocation ? "Detecting..." : "Use GPS"}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        isServiceAvailable ? handleGetStartedRedirect() : setIsUnavailableModalOpen(true)
                      }
                      className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] text-white text-xs sm:text-sm font-bold shadow-[0_6px_20px_rgba(5,172,95,0.35)] transition-all cursor-pointer whitespace-nowrap"
                    >
                      <span>{isServiceAvailable ? "Order Now" : "Notify Me"}</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Area Dropdown */}
                <AnimatePresence>
                  {isLocationDropdownOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: 8 }}
                      className="absolute left-0 right-0 mt-2 rounded-2xl bg-[#0F172A] border border-white/15 shadow-2xl p-2 z-50 max-h-72 overflow-y-auto"
                    >
                      <div className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-emerald-400">
                        Active Zones (15-Min Pickup Live)
                      </div>
                      {SERVICEABLE_LOCALITIES.map((loc) => (
                        <button
                          key={loc.name}
                          type="button"
                          onClick={() => handleSelectLocality(loc)}
                          className="w-full flex items-center justify-between px-3 py-2 rounded-xl hover:bg-white/10 text-left text-xs text-slate-200 transition-colors cursor-pointer"
                        >
                          <span className="truncate font-medium">{loc.name}</span>
                          <span className="text-[11px] text-emerald-400 shrink-0 ml-2">{loc.eta}</span>
                        </button>
                      ))}
                      <div className="px-3 py-1.5 mt-1 text-[10px] font-bold uppercase tracking-wider text-amber-400 border-t border-white/10">
                        Upcoming Expansion Cities
                      </div>
                      {EXPANSION_LOCALITIES.map((loc) => (
                        <button
                          key={loc.name}
                          type="button"
                          onClick={() => handleSelectLocality(loc)}
                          className="w-full flex items-center justify-between px-3 py-2 rounded-xl hover:bg-white/10 text-left text-xs text-slate-400 transition-colors cursor-pointer"
                        >
                          <span className="truncate">{loc.name}</span>
                          <span className="text-[11px] text-amber-300 shrink-0 ml-2">{loc.eta}</span>
                        </button>
                      ))}
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.div>

              {/* App Store + Direct APK + Rating Row (Pronto Trust + Zomato CTAs) */}
              <motion.div
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.5, delay: 0.28 }}
                className="flex flex-wrap items-center gap-3 pt-1"
              >
                <a
                  href={APK_CUSTOMER_DOWNLOAD_URL}
                  download
                  className="inline-flex items-center gap-3 px-4 py-2.5 rounded-xl bg-white text-[#080C16] hover:bg-slate-100 transition-all shadow-lg hover:-translate-y-0.5"
                >
                  <IconGooglePlay className="w-6 h-6 text-[#05AC5F]" />
                  <div className="text-left leading-tight">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 block">
                      Download Android
                    </span>
                    <span className="text-sm font-bold block">QuickPress APK</span>
                  </div>
                </a>

                <button
                  type="button"
                  onClick={() => handleGetStartedRedirect()}
                  className="inline-flex items-center gap-3 px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/20 text-white transition-all hover:-translate-y-0.5 cursor-pointer"
                >
                  <IconApple className="w-6 h-6 text-white" />
                  <div className="text-left leading-tight">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-300 block">
                      Download on
                    </span>
                    <span className="text-sm font-bold block">App Store</span>
                  </div>
                </button>

                <div className="flex items-center gap-2 pl-1 text-xs text-slate-300">
                  <div className="flex items-center text-amber-400">
                    {[1, 2, 3, 4, 5].map((i) => (
                      <Star key={i} className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                    ))}
                  </div>
                  <span className="font-semibold text-white">4.9</span>
                  <span className="text-slate-400">Kasganj Rated</span>
                </div>
              </motion.div>

              {/* Pronto City Pill Strip */}
              <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px]">
                <span className="font-bold tracking-wider uppercase text-slate-400 mr-1">LIVE ZONES:</span>
                {["Soron Gate", "Civil Lines", "Nadrai Gate", "Awas Vikas"].map((zone) => (
                  <button
                    key={zone}
                    type="button"
                    onClick={() => {
                      setSelectedLocation(`${zone}, Kasganj`);
                      setIsServiceAvailable(true);
                    }}
                    className="px-3 py-1 rounded-full bg-white/8 hover:bg-[#05AC5F]/20 border border-white/12 text-slate-200 transition-colors cursor-pointer"
                  >
                    {zone}
                  </button>
                ))}
              </div>
            </div>

            {/* Right Column: Parallax 3D Phone Frame + Orbital Floating Glass Badges */}
            <div className="lg:col-span-5 relative flex justify-center lg:justify-end">
              <motion.div style={{ y: phoneParallaxY }} className="relative z-10 w-full max-w-[330px]">
                <IPhone15OrderTracking onOpenBooking={() => handleGetStartedRedirect()} onShowToast={onShowToast} />
              </motion.div>

              {/* Floating Orbital Badge 1 (Top Left) */}
              <motion.div
                style={{ y: badgeFloatY }}
                initial={{ opacity: 0, x: -20 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: 0.45, duration: 0.5 }}
                className="hidden sm:flex items-center gap-2.5 px-3.5 py-2.5 rounded-2xl bg-[#0F172A]/90 backdrop-blur-xl border border-white/15 shadow-2xl absolute top-14 -left-4 z-20"
              >
                <div className="w-8 h-8 rounded-xl bg-[#05AC5F]/20 text-[#05AC5F] flex items-center justify-center">
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <div>
                  <p className="text-[11px] font-bold text-white leading-tight">OTP Bag Seal</p>
                  <p className="text-[10px] text-slate-400">Zero Mix-Up Tracking</p>
                </div>
              </motion.div>

              {/* Floating Orbital Badge 2 (Bottom Left) */}
              <motion.div
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: 0.55, duration: 0.5 }}
                className="hidden sm:flex items-center gap-2.5 px-3.5 py-2.5 rounded-2xl bg-white text-[#0C0C0C] shadow-2xl absolute bottom-20 -left-8 z-20"
              >
                <div className="w-8 h-8 rounded-xl bg-[#1E5EFF] text-white flex items-center justify-center">
                  <Clock className="w-4 h-4" />
                </div>
                <div>
                  <p className="text-[11px] font-bold leading-tight">15-Min Pickup</p>
                  <p className="text-[10px] text-slate-500">24h Standard Delivery</p>
                </div>
              </motion.div>
            </div>
          </div>

          {/* Scroll Down Indicator (Zomato Hero Signature) */}
          <div className="hidden lg:flex justify-center mt-10">
            <a
              href="#scale-story"
              className="inline-flex flex-col items-center gap-1 text-xs font-medium text-slate-400 hover:text-white transition-colors"
            >
              <span>Scroll down</span>
              <ChevronDown className="w-4 h-4 animate-bounce text-[#05AC5F]" />
            </a>
          </div>
        </div>
      </section>

      {/* ═══════════════════════════════════════════════════════════════════════
          BAND 2: CONCAVE WHITE TRANSITION + ZOMATO SCALE PILL (Pronto Cleanliness)
      ═══════════════════════════════════════════════════════════════════════ */}
      <section
        id="scale-story"
        className="relative -mt-10 rounded-t-[36px] bg-white pt-16 sm:pt-24 pb-16 overflow-hidden border-t border-white/20"
      >
        <div className="absolute inset-0 qp-dot-grid-light qp-dot-mask-corner pointer-events-none" />
        <div className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.3 }}
            transition={{ duration: 0.55 }}
          >
            <span className="text-xs font-bold tracking-[0.2em] uppercase text-[#1E5EFF] block mb-3">
              THE OPTION A MARKETPLACE
            </span>
            <h2 className="text-3xl sm:text-5xl lg:text-[56px] font-bold tracking-[-0.04em] leading-[1.1] text-[#0C0C0C] max-w-3xl mx-auto">
              Neighborhood trust meets <span className="text-[#05AC5F]">real-time tech.</span>
            </h2>
            <p className="text-base sm:text-lg text-[#4B5563] max-w-2xl mx-auto mt-4 leading-relaxed">
              QuickPress connects you directly with verified local laundromat owners while our dedicated Captain fleet handles 15-minute pickups, OTP handovers, and doorstep returns.
            </p>
          </motion.div>

          {/* Zomato Horizontal Divided Elevated Pill */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.3 }}
            transition={{ duration: 0.55, delay: 0.1 }}
            className="mt-12 grid grid-cols-1 md:grid-cols-3 rounded-3xl bg-white border border-[#DDE5ED] shadow-[0_18px_50px_rgba(15,23,42,0.06)] divide-y md:divide-y-0 md:divide-x divide-[#DDE5ED]"
          >
            {[
              { stat: "15 Mins", label: "Express Doorstep Pickup Window", accent: "text-[#05AC5F]" },
              { stat: "24 Hours", label: "Standard Partner Turnaround", accent: "text-[#1E5EFF]" },
              { stat: "Zero Mix-Up", label: "Separate OTP & QR Bag Tagging", accent: "text-[#0C0C0C]" },
            ].map((item) => (
              <div key={item.stat} className="px-6 py-8 flex flex-col items-center justify-center">
                <span className={`text-3xl sm:text-4xl font-extrabold tracking-tight ${item.accent}`}>
                  {item.stat}
                </span>
                <span className="text-xs sm:text-sm font-medium text-[#596378] mt-1.5">
                  {item.label}
                </span>
              </div>
            ))}
          </motion.div>
        </div>
      </section>

      {/* ═══════════════════════════════════════════════════════════════════════
          BAND 3: ZOMATO "WHAT'S WAITING ON THE APP" FEATURE CLOUD
      ═══════════════════════════════════════════════════════════════════════ */}
      <section className="py-20 sm:py-24 bg-gradient-to-b from-[#F4F8FF] via-[#F9FAFC] to-white border-y border-[#DDE5ED] overflow-hidden">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto mb-14">
            <span className="text-xs font-bold tracking-[0.2em] uppercase text-[#05AC5F] block mb-2">
              INSIDE THE APP
            </span>
            <h2 className="text-3xl sm:text-5xl font-bold tracking-[-0.04em] text-[#0C0C0C]">
              What&apos;s waiting for you on QuickPress?
            </h2>
            <p className="text-sm sm:text-base text-[#596378] mt-3">
              Built like quick-commerce from top to bottom — zero guesswork, live updates at every step.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
            {/* Left Floating Cloud (4 Tiles) */}
            <div className="lg:col-span-4 grid grid-cols-2 gap-4">
              {FEATURE_TILES.slice(0, 4).map((tile, idx) => {
                const Icon = tile.icon;
                return (
                  <motion.button
                    key={tile.title}
                    type="button"
                    whileHover={{ y: -6, scale: 1.03 }}
                    onClick={() => setActiveFeaturePreview(idx)}
                    className={`p-5 rounded-3xl bg-white border text-left transition-all cursor-pointer shadow-[0_12px_30px_rgba(15,23,42,0.05)] ${
                      activeFeaturePreview === idx ? "border-[#1E5EFF] ring-2 ring-[#1E5EFF]/15" : "border-[#DDE5ED]"
                    }`}
                  >
                    <div className={`w-10 h-10 rounded-2xl flex items-center justify-center mb-3 ${tile.accent}`}>
                      <Icon className="w-5 h-5" />
                    </div>
                    <h3 className="font-accent text-sm font-bold text-[#0C0C0C]">{tile.title}</h3>
                    <p className="text-xs text-[#64748B] mt-1">{tile.sub}</p>
                  </motion.button>
                );
              })}
            </div>

            {/* Center Interactive Mini Phone Showcase */}
            <div className="lg:col-span-4 flex justify-center">
              <div className="w-full max-w-[300px] rounded-[40px] p-3 bg-[#080C16] shadow-[0_28px_70px_rgba(15,23,42,0.22)] border border-slate-700">
                <div className="rounded-[30px] bg-white p-5 min-h-[340px] flex flex-col justify-between">
                  <div>
                    <div className="w-20 h-4 bg-[#080C16] rounded-full mx-auto mb-5" />
                    <div className="flex items-center justify-between text-xs font-semibold text-slate-400 mb-3">
                      <span>QuickPress Live Preview</span>
                      <span className="text-[#05AC5F] font-bold">● Active</span>
                    </div>

                    <AnimatePresence mode="wait">
                      <motion.div
                        key={activeFeaturePreview}
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -10 }}
                        transition={{ duration: 0.2 }}
                        className="rounded-2xl bg-[#F8FAFC] border border-[#DDE5ED] p-4"
                      >
                        <div className="flex items-center gap-3 mb-2">
                          <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${FEATURE_TILES[activeFeaturePreview].accent}`}>
                            {React.createElement(FEATURE_TILES[activeFeaturePreview].icon, { className: "w-4 h-4" })}
                          </div>
                          <div>
                            <p className="text-sm font-bold text-[#0C0C0C]">
                              {FEATURE_TILES[activeFeaturePreview].title}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {FEATURE_TILES[activeFeaturePreview].sub}
                            </p>
                          </div>
                        </div>
                        <div className="mt-3 pt-3 border-t border-slate-200/80 space-y-2 text-[11px] text-slate-600">
                          <div className="flex justify-between">
                            <span>Pickup OTP</span>
                            <span className="font-mono font-bold text-[#0C0C0C]">4829</span>
                          </div>
                          <div className="flex justify-between">
                            <span>Standard Turnaround</span>
                            <span className="font-semibold text-[#05AC5F]">24 Hours</span>
                          </div>
                        </div>
                      </motion.div>
                    </AnimatePresence>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleGetStartedRedirect()}
                    className="mt-5 w-full py-3 rounded-2xl bg-[#1E5EFF] hover:bg-[#1244CC] text-white text-xs font-bold transition-colors cursor-pointer"
                  >
                    Try in QuickPress App →
                  </button>
                </div>
              </div>
            </div>

            {/* Right Floating Cloud (4 Tiles) */}
            <div className="lg:col-span-4 grid grid-cols-2 gap-4">
              {FEATURE_TILES.slice(4, 8).map((tile, i) => {
                const idx = i + 4;
                const Icon = tile.icon;
                return (
                  <motion.button
                    key={tile.title}
                    type="button"
                    whileHover={{ y: -6, scale: 1.03 }}
                    onClick={() => setActiveFeaturePreview(idx)}
                    className={`p-5 rounded-3xl bg-white border text-left transition-all cursor-pointer shadow-[0_12px_30px_rgba(15,23,42,0.05)] ${
                      activeFeaturePreview === idx ? "border-[#05AC5F] ring-2 ring-[#05AC5F]/15" : "border-[#DDE5ED]"
                    }`}
                  >
                    <div className={`w-10 h-10 rounded-2xl flex items-center justify-center mb-3 ${tile.accent}`}>
                      <Icon className="w-5 h-5" />
                    </div>
                    <h3 className="font-accent text-sm font-bold text-[#0C0C0C]">{tile.title}</h3>
                    <p className="text-xs text-[#64748B] mt-1">{tile.sub}</p>
                  </motion.button>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* ═══════════════════════════════════════════════════════════════════════
          BAND 4: PRONTO 3D ISOMETRIC SERVICES GRID (#F9FAFC)
      ═══════════════════════════════════════════════════════════════════════ */}
      <section id="services" className="relative py-20 sm:py-28 bg-white overflow-hidden">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-12">
            <div>
              <span className="text-xs font-bold tracking-[0.2em] uppercase text-[#05AC5F] block mb-2">
                TRANSPARENT RATE CARD
              </span>
              <h2 className="text-3xl sm:text-5xl font-bold tracking-[-0.04em] text-[#0C0C0C]">
                Book trusted garment care.
              </h2>
              <p className="text-sm sm:text-base text-[#596378] mt-2">
                Verified local partner pricing with zero hidden fees. Tap any card to see exact inclusions.
              </p>
            </div>

            {/* Clean Search Filter */}
            <div className="relative w-full md:w-80">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search wash, dry clean, shoes..."
                className="w-full pl-10 pr-4 py-2.5 rounded-2xl bg-[#F9FAFC] border border-[#DDE5ED] focus:border-[#1E5EFF] focus:outline-none text-sm text-[#0C0C0C]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {filteredServices.map((svc, idx) => (
              <motion.div
                key={svc.key || svc.id}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.15 }}
                transition={{ duration: 0.35, delay: idx * 0.04 }}
                whileHover={{ y: -5 }}
                onClick={() => onSelectService(svc)}
                className="group relative rounded-[24px] bg-[#F9FAFC] hover:bg-white border border-[#DDE5ED] hover:border-[#05AC5F] p-5 flex flex-col justify-between transition-all duration-200 cursor-pointer shadow-[0_6px_24px_rgba(15,23,42,0.03)] hover:shadow-[0_18px_40px_rgba(5,172,95,0.1)]"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-white border border-[#DDE5ED] text-[#475569]">
                      {svc.category}
                    </span>
                    <span className="text-xs font-bold text-[#05AC5F]">{svc.price}</span>
                  </div>

                  {/* 3D Isometric Miniature Diorama Stage */}
                  <div className="w-full h-36 rounded-2xl bg-white border border-[#EEF2F6] flex items-center justify-center mb-4 overflow-hidden">
                    <div className="transition-transform duration-300 group-hover:scale-110 group-hover:-rotate-2">
                      {renderServiceDiorama(svc.id || svc.title)}
                    </div>
                  </div>

                  <h3 className="font-accent text-lg font-bold text-[#0C0C0C] group-hover:text-[#048A4C] transition-colors">
                    {svc.title}
                  </h3>
                  <p className="text-xs text-[#64748B] mt-1.5 leading-relaxed line-clamp-2">
                    {svc.tagline}
                  </p>
                </div>

                <div className="mt-5 pt-3 border-t border-[#E2E8F0] flex items-center justify-between text-xs font-semibold text-[#0C0C0C]">
                  <span className="text-slate-500">{svc.turnaround}</span>
                  <span className="inline-flex items-center gap-1 text-[#1E5EFF] group-hover:translate-x-1 transition-transform">
                    Details <ArrowRight className="w-3.5 h-3.5" />
                  </span>
                </div>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* ═══════════════════════════════════════════════════════════════════════
          BAND 5: ZOMATO BLACK & GOLD SPOTLIGHT — QUICKPRESS PLUS
      ═══════════════════════════════════════════════════════════════════════ */}
      <section
        id="plus"
        ref={plusRef}
        className="relative py-24 sm:py-32 bg-[#000000] text-white overflow-hidden rounded-[36px] sm:rounded-[48px] mx-2 sm:mx-4"
      >
        {/* Subtle Gold Halo & Parallax 3D Coins */}
        <div
          className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[620px] h-[360px] rounded-full blur-[140px] opacity-20 pointer-events-none"
          style={{ background: "radial-gradient(circle, #E9C789 0%, transparent 70%)" }}
        />

        <motion.div
          style={{ y: coinLeftY }}
          className="hidden lg:block absolute top-14 left-10 opacity-85 pointer-events-none"
        >
          <GoldPlusCrown3D className="w-32 h-32 -rotate-12" />
        </motion.div>

        <motion.div
          style={{ y: coinRightY }}
          className="hidden lg:block absolute bottom-14 right-10 opacity-85 pointer-events-none"
        >
          <GoldPlusCrown3D className="w-28 h-28 rotate-12" />
        </motion.div>

        <div className="relative z-10 max-w-5xl mx-auto px-4 sm:px-6 text-center">
          <span className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full border border-[#E9C789]/35 bg-[#E9C789]/10 text-[#E9C789] text-xs font-bold tracking-widest uppercase mb-5">
            ★ QUICKPRESS PLUS MEMBERSHIP ★
          </span>

          <h2 className="text-4xl sm:text-6xl font-extrabold tracking-[-0.04em] leading-tight">
            <span className="qp-gold-text">Zero Delivery Fees.</span>
            <br />
            <span className="qp-gold-subtle-text">Built for Weekly Households.</span>
          </h2>

          <p className="text-sm sm:text-base text-zinc-400 max-w-2xl mx-auto mt-4">
            Predictable distance-smart delivery benefits engineered so every neighborhood laundry run saves you money cleanly.
          </p>

          {/* 2 Headline Benefit Pillars */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 mt-12 text-left">
            <div className="p-7 rounded-3xl bg-zinc-950 border border-[#E9C789]/30 shadow-[0_0_40px_rgba(233,199,137,0.06)]">
              <div className="text-xs font-bold uppercase tracking-widest text-[#E9C789] mb-2">
                LOCAL HUBS (0 – {plusRules.maxBaseKm} KM)
              </div>
              <h3 className="text-2xl sm:text-3xl font-bold qp-gold-subtle-text">
                ₹0 Delivery at ₹{plusRules.mov5km}+
              </h3>
              <p className="text-xs sm:text-sm text-zinc-400 mt-2 leading-relaxed">
                Free doorstep pickup &amp; round-trip delivery on orders ₹{plusRules.mov5km} and above at neighborhood laundromats within {plusRules.maxBaseKm} km.
              </p>
            </div>

            <div className="p-7 rounded-3xl bg-zinc-950 border border-[#E9C789]/30 shadow-[0_0_40px_rgba(233,199,137,0.06)]">
              <div className="text-xs font-bold uppercase tracking-widest text-[#E9C789] mb-2">
                EXTENDED RADIUS ({plusRules.maxBaseKm} – {plusRules.maxExtKm} KM)
              </div>
              <h3 className="text-2xl sm:text-3xl font-bold qp-gold-subtle-text">
                Free Delivery at ₹{plusRules.mov8km}+
              </h3>
              <p className="text-xs sm:text-sm text-zinc-400 mt-2 leading-relaxed">
                Cross-city dry clean &amp; specialty partners up to {plusRules.maxExtKm} km deliver free at ₹{plusRules.mov8km}+, with Elite VIP fair-use up to {plusRules.eliteCap} orders/mo.
              </p>
            </div>
          </div>

          <div className="mt-10 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={() => handleGetStartedRedirect()}
              className="px-7 py-3.5 rounded-full bg-gradient-to-r from-[#C9973E] via-[#F2D59B] to-[#C9973E] text-[#0C0C0C] font-bold text-sm hover:scale-[1.03] transition-transform cursor-pointer shadow-[0_12px_36px_rgba(233,199,137,0.28)]"
            >
              Unlock QuickPress Plus in App →
            </button>
          </div>
        </div>
      </section>

      {/* ═══════════════════════════════════════════════════════════════════════
          BAND 6: PRONTO DARK #0C0C0C "HOW IT WORKS" WITH IN-CARD WORKFLOW UI
      ═══════════════════════════════════════════════════════════════════════ */}
      <section id="how-it-works" className="py-20 sm:py-28 bg-[#0C0C0C] text-white mt-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl mb-14">
            <span className="text-xs font-bold tracking-[0.2em] uppercase text-[#05AC5F] block mb-2">
              HOW IT WORKS
            </span>
            <h2 className="text-3xl sm:text-5xl font-bold tracking-[-0.04em] text-white">
              Simple steps to fresh clothes.
            </h2>
            <p className="text-sm sm:text-base text-zinc-400 mt-3">
              From pickup OTP to fresh doorstep drop — transparent tracking at every single touchpoint.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {[
              {
                step: "STEP 01",
                title: "Book Pickup in 15 Mins",
                desc: "Select Wash & Fold, Steam Iron, or Dry Clean, pick your trusted local shop, and confirm instant or scheduled slot.",
                badge: "Express Slot Ready",
                metric: "Captain dispatched in ~2 mins",
                gradient: "from-[#05AC5F] to-[#048A4C]",
              },
              {
                step: "STEP 02",
                title: "OTP Seal & Partner Care",
                desc: "Your Captain verifies your Pickup OTP at the doorstep and hands off tagged bags straight to your selected partner hub.",
                badge: "Pickup OTP • 7241",
                metric: "Separate bag tag assigned",
                gradient: "from-[#1E5EFF] to-[#1244CC]",
              },
              {
                step: "STEP 03",
                title: "Track Live & Pay Securely",
                desc: "Watch Captain GPS back to your door within 24h standard turnaround, confirm Delivery OTP, and view your digital GST invoice.",
                badge: "Digital Invoice Ready",
                metric: "UPI, Cash & Wallet Supported",
                gradient: "from-[#0F172A] to-[#1E293B]",
              },
            ].map((item) => (
              <div key={item.step} className="group flex flex-col">
                <div
                  className={`relative rounded-[28px] p-6 bg-gradient-to-br ${item.gradient} min-h-[260px] flex flex-col justify-between overflow-hidden border border-white/10 shadow-xl`}
                >
                  <div className="absolute inset-0 qp-dot-grid-dark opacity-50 pointer-events-none" />
                  <div className="relative z-10 flex justify-between items-center">
                    <span className="text-[11px] font-bold px-3 py-1 rounded-full bg-black/30 backdrop-blur-md border border-white/15 text-white">
                      {item.badge}
                    </span>
                    <span className="text-xs font-mono text-white/80">{item.step}</span>
                  </div>

                  {/* Mini Phone Status Widget Inside Pronto Card */}
                  <div className="relative z-10 mt-6 rounded-2xl bg-white text-[#0C0C0C] p-4 shadow-2xl group-hover:-translate-y-1 transition-transform">
                    <div className="flex items-center justify-between text-[11px] text-slate-500 mb-1">
                      <span>Order Status</span>
                      <span className="text-[#05AC5F] font-bold">● Live</span>
                    </div>
                    <p className="text-sm font-bold text-[#0C0C0C]">{item.metric}</p>
                    <div className="mt-2.5 h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                      <div className="h-full w-3/4 rounded-full bg-[#05AC5F]" />
                    </div>
                  </div>
                </div>

                <div className="pt-5">
                  <span className="text-xs font-bold tracking-widest text-[#05AC5F] uppercase">{item.step}</span>
                  <h3 className="font-accent text-xl sm:text-2xl font-bold text-white mt-1">{item.title}</h3>
                  <p className="text-xs sm:text-sm text-zinc-400 mt-2 leading-relaxed">{item.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ═══════════════════════════════════════════════════════════════════════
          BAND 7: ZOMATO "ETERNAL"-STYLE 3-APP ECOSYSTEM SUITE
      ═══════════════════════════════════════════════════════════════════════ */}
      <section id="ecosystem" className="py-20 sm:py-28 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto mb-14">
            <div className="flex items-center justify-center gap-4 mb-3">
              <span className="h-px w-12 bg-[#DDE5ED]" />
              <span className="text-xs font-bold tracking-[0.25em] uppercase text-[#596378]">
                QUICKPRESS ECOSYSTEM
              </span>
              <span className="h-px w-12 bg-[#DDE5ED]" />
            </div>
            <h2 className="text-3xl sm:text-5xl font-bold tracking-[-0.04em] text-[#0C0C0C]">
              One network. Three dedicated apps.
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-stretch">
            {/* App 1: Customer */}
            <motion.div
              whileHover={{ y: -6 }}
              className="rounded-[32px] p-7 bg-gradient-to-b from-[#ECFDF5] to-[#F7FEFA] border-[2px] border-[#BBF7D0] flex flex-col justify-between shadow-sm"
            >
              <div>
                <img
                  src={customerLogo}
                  alt="QuickPress Customer App"
                  className="w-20 h-20 rounded-2xl object-cover shadow-md border border-white mb-6"
                />
                <h3 className="font-accent text-2xl font-bold text-[#0C0C0C]">QuickPress Customer</h3>
                <p className="text-sm text-[#475569] mt-2 leading-relaxed">
                  Compare nearby vetted laundromats, apply Plus free delivery, track Captains live &amp; get GST invoices.
                </p>
              </div>
              <div className="mt-8 flex flex-wrap items-center gap-3">
                <a
                  href="/apks/QuickPress-Customer.apk"
                  download
                  className="inline-flex items-center gap-1.5 text-sm font-bold text-[#048A4C] hover:underline"
                >
                  Download APK <ArrowRight className="w-4 h-4" />
                </a>
              </div>
            </motion.div>

            {/* App 2: Partner (Elevated Center Card like Zomato District) */}
            <motion.div
              whileHover={{ y: -6 }}
              className="rounded-[32px] p-7 bg-gradient-to-b from-[#EFF6FF] to-[#F8FAFF] border-[2px] border-[#BFDBFE] flex flex-col justify-between shadow-lg md:-my-3"
            >
              <div>
                <img
                  src={partnerLogo}
                  alt="QuickPress Partner App"
                  className="w-20 h-20 rounded-2xl object-cover shadow-md border border-white mb-6"
                />
                <h3 className="font-accent text-2xl font-bold text-[#0C0C0C]">QuickPress Partner</h3>
                <p className="text-sm text-[#475569] mt-2 leading-relaxed">
                  Digitize your laundry shop with real-time order queue, dynamic service rate cards, KYC, &amp; weekly settled payouts.
                </p>
              </div>
              <div className="mt-8 flex flex-wrap items-center gap-4">
                <a
                  href="/apks/QuickPress-Partner.apk"
                  download
                  className="inline-flex items-center gap-1.5 text-sm font-bold text-[#1E5EFF] hover:underline"
                >
                  Download APK <ArrowRight className="w-4 h-4" />
                </a>
                <button
                  type="button"
                  onClick={() => onOpenModal("partner")}
                  className="text-xs font-bold px-3.5 py-1.5 rounded-full bg-[#1E5EFF] text-white cursor-pointer hover:bg-[#1244CC]"
                >
                  Apply Store
                </button>
              </div>
            </motion.div>

            {/* App 3: Captain */}
            <motion.div
              whileHover={{ y: -6 }}
              className="rounded-[32px] p-7 bg-gradient-to-b from-[#FFFBEB] to-[#FFFEFA] border-[2px] border-[#FDE68A] flex flex-col justify-between shadow-sm"
            >
              <div>
                <img
                  src={captainLogo}
                  alt="QuickPress Captain App"
                  className="w-20 h-20 rounded-2xl object-cover shadow-md border border-white mb-6"
                />
                <h3 className="font-accent text-2xl font-bold text-[#0C0C0C]">QuickPress Captain</h3>
                <p className="text-sm text-[#475569] mt-2 leading-relaxed">
                  Keep 100% of every round-trip fare &amp; customer tips (0% commission), complete OTP drops &amp; withdraw cleanly.
                </p>
              </div>
              <div className="mt-8">
                <a
                  href="/apks/QuickPress-Captain.apk"
                  download
                  className="inline-flex items-center gap-1.5 text-sm font-bold text-[#B45309] hover:underline"
                >
                  Download Captain APK <ArrowRight className="w-4 h-4" />
                </a>
              </div>
            </motion.div>
          </div>
        </div>
      </section>

      {/* ═══════════════════════════════════════════════════════════════════════
          BAND 8: PRONTO DUAL-ROW COUNTER-SCROLLING TESTIMONIALS MARQUEE
      ═══════════════════════════════════════════════════════════════════════ */}
      <section className="py-20 bg-[#F9FAFC] border-y border-[#DDE5ED] overflow-hidden">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mb-12 text-center">
          <span className="text-xs font-bold tracking-[0.2em] uppercase text-[#05AC5F] block mb-2">
            COMMUNITY VOICE
          </span>
          <h2 className="text-3xl sm:text-5xl font-bold tracking-[-0.04em] text-[#0C0C0C]">
            Loved by Kasganj households &amp; partners.
          </h2>
        </div>

        <div className="qp-marquee-wrap qp-marquee-fade space-y-5">
          {/* Row 1: Left */}
          <div className="qp-marquee-track-left gap-5">
            {[...REVIEWS_ROW_1, ...REVIEWS_ROW_1].map((r, idx) => (
              <div
                key={`r1-${idx}`}
                className="w-[330px] sm:w-[370px] shrink-0 rounded-[24px] bg-white border border-[#DDE5ED] p-6 shadow-xs"
              >
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-1 text-[#05AC5F]">
                    {[1, 2, 3, 4, 5].map((s) => (
                      <Star key={s} className="w-3.5 h-3.5 fill-[#05AC5F]" />
                    ))}
                  </div>
                  <span className="text-xs font-bold text-slate-400">{r.rating} ★</span>
                </div>
                <p className="text-sm text-[#334155] leading-relaxed">&ldquo;{r.quote}&rdquo;</p>
                <div className="mt-4 pt-3 border-t border-slate-100 flex items-center gap-3">
                  <div className="w-9 h-9 rounded-full bg-[#ECFDF5] text-[#048A4C] font-bold text-xs flex items-center justify-center">
                    {r.name[0]}
                  </div>
                  <div>
                    <p className="text-xs font-bold text-[#0C0C0C]">{r.name}</p>
                    <p className="text-[11px] text-slate-500">{r.area}</p>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Row 2: Right */}
          <div className="qp-marquee-track-right gap-5">
            {[...REVIEWS_ROW_2, ...REVIEWS_ROW_2].map((r, idx) => (
              <div
                key={`r2-${idx}`}
                className="w-[330px] sm:w-[370px] shrink-0 rounded-[24px] bg-white border border-[#DDE5ED] p-6 shadow-xs"
              >
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-1 text-[#1E5EFF]">
                    {[1, 2, 3, 4, 5].map((s) => (
                      <Star key={s} className="w-3.5 h-3.5 fill-[#1E5EFF]" />
                    ))}
                  </div>
                  <span className="text-xs font-bold text-slate-400">{r.rating} ★</span>
                </div>
                <p className="text-sm text-[#334155] leading-relaxed">&ldquo;{r.quote}&rdquo;</p>
                <div className="mt-4 pt-3 border-t border-slate-100 flex items-center gap-3">
                  <div className="w-9 h-9 rounded-full bg-[#EFF6FF] text-[#1E5EFF] font-bold text-xs flex items-center justify-center">
                    {r.name[0]}
                  </div>
                  <div>
                    <p className="text-xs font-bold text-[#0C0C0C]">{r.name}</p>
                    <p className="text-[11px] text-slate-500">{r.area}</p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ═══════════════════════════════════════════════════════════════════════
          BAND 9: PRONTO CLEAN ACCORDION FAQS
      ═══════════════════════════════════════════════════════════════════════ */}
      <section id="faqs" className="py-20 sm:py-24 bg-white">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-12">
            <span className="text-xs font-bold tracking-[0.2em] uppercase text-[#1E5EFF] block mb-2">
              FREQUENTLY ASKED
            </span>
            <h2 className="text-3xl sm:text-5xl font-bold tracking-[-0.04em] text-[#0C0C0C]">
              Everything you want to know.
            </h2>
          </div>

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
                    className="w-full px-5 py-4 flex items-center justify-between gap-4 text-left cursor-pointer"
                  >
                    <span className="text-sm sm:text-base font-bold text-[#0C0C0C]">{faq.q}</span>
                    <ChevronDown
                      className={`w-5 h-5 text-slate-500 shrink-0 transition-transform duration-200 ${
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
                        <p className="px-5 pb-5 text-xs sm:text-sm text-[#475569] leading-relaxed">
                          {faq.a}
                        </p>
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
          BAND 10: ZOMATO + PRONTO QR PHONE DOWNLOAD CTA CARD
      ═══════════════════════════════════════════════════════════════════════ */}
      <section className="py-12 sm:py-20 px-4 sm:px-6 lg:px-8 bg-white">
        <div className="max-w-6xl mx-auto rounded-[36px] bg-gradient-to-br from-[#ECFDF5] via-[#E8F5EE] to-[#DBEAFE] border-2 border-[#BFDBFE] p-8 sm:p-12 lg:p-14 relative overflow-hidden shadow-[0_24px_60px_rgba(30,94,255,0.08)]">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
            {/* Left Copy + Email App Link Sender */}
            <div className="lg:col-span-7 space-y-5 text-left">
              <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/80 text-[#048A4C] text-xs font-bold border border-[#A7F3D0]">
                <Smartphone className="w-3.5 h-3.5" />
                GET THE APP
              </span>
              <h2 className="text-3xl sm:text-5xl font-bold tracking-[-0.04em] text-[#0C0C0C] leading-[1.08]">
                Download QuickPress on your phone.
              </h2>
              <p className="text-sm sm:text-base text-[#334155] max-w-lg">
                Schedule your first 15-minute doorstep pickup, apply Plus free delivery, and track your Captain live.
              </p>

              {/* Email App Links Form */}
              <form onSubmit={handleSendAppLinks} className="flex flex-col sm:flex-row gap-2.5 max-w-md pt-1">
                <div className="relative flex-1">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    value={emailInput}
                    onChange={(e) => setEmailInput(e.target.value)}
                    placeholder="Enter your email for direct app links"
                    className="w-full pl-10 pr-3 py-3 rounded-2xl bg-white border border-[#CBD5E1] focus:border-[#1E5EFF] focus:outline-none text-sm text-[#0C0C0C]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={isSubmittingEmail}
                  className="px-5 py-3 rounded-2xl bg-[#080C16] hover:bg-[#1E5EFF] text-white text-xs sm:text-sm font-bold transition-colors cursor-pointer shrink-0"
                >
                  {isSubmittingEmail ? "Sending..." : "Send Link"}
                </button>
              </form>
              {emailSuccessMsg && (
                <p className="text-xs font-semibold text-[#048A4C]">{emailSuccessMsg}</p>
              )}

              {/* Store Badges */}
              <div className="flex flex-wrap gap-3 pt-2">
                <a
                  href={APK_CUSTOMER_DOWNLOAD_URL}
                  download
                  className="inline-flex items-center gap-2.5 px-4 py-2.5 rounded-xl bg-[#080C16] text-white hover:bg-[#1E293B] transition-colors"
                >
                  <IconGooglePlay className="w-5 h-5 text-[#05AC5F]" />
                  <div className="leading-tight">
                    <span className="text-[9px] uppercase tracking-wider text-slate-400 block">Android APK</span>
                    <span className="text-xs font-bold block">Direct Download</span>
                  </div>
                </a>
                <button
                  type="button"
                  onClick={() => handleGetStartedRedirect()}
                  className="inline-flex items-center gap-2.5 px-4 py-2.5 rounded-xl bg-white text-[#080C16] border border-[#CBD5E1] hover:border-[#080C16] transition-colors cursor-pointer"
                >
                  <IconApple className="w-5 h-5" />
                  <div className="leading-tight text-left">
                    <span className="text-[9px] uppercase tracking-wider text-slate-500 block">iOS App Store</span>
                    <span className="text-xs font-bold block">Launch QuickPress</span>
                  </div>
                </button>
              </div>
            </div>

            {/* Right Framed iPhone QR Mockup (Zomato Desktop-to-Mobile Banner) */}
            <div className="lg:col-span-5 flex justify-center lg:justify-end">
              <div className="w-64 rounded-[38px] p-3 bg-[#080C16] shadow-2xl border border-slate-700 rotate-1 hover:rotate-0 transition-transform duration-300">
                <div className="rounded-[28px] bg-white p-6 flex flex-col items-center text-center">
                  <div className="w-16 h-3.5 bg-[#080C16] rounded-full mb-4" />
                  <p className="text-xs font-bold text-[#0C0C0C] mb-3">
                    Scan QR to open QuickPress App
                  </p>
                  <div className="p-2.5 rounded-2xl border-2 border-[#E2E8F0] shadow-inner bg-white">
                    <QuickPressQrCodeSvg className="w-36 h-36" />
                  </div>
                  <p className="text-[11px] font-semibold text-[#1E5EFF] mt-3">
                    withquickpress.com
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Unavailable City Expansion Waitlist Modal */}
      <AreaUnavailableModal
        isOpen={isUnavailableModalOpen}
        cityName={unavailableCityName || selectedLocation}
        onClose={() => setIsUnavailableModalOpen(false)}
        onSwitchToKasganj={() => {
          setSelectedLocation("Soron Gate & Central Market, Kasganj");
          setIsServiceAvailable(true);
          setIsUnavailableModalOpen(false);
          onShowToast("Switched back to live Kasganj hub!");
        }}
        onShowToast={onShowToast}
      />
    </div>
  );
}

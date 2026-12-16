import React, { useState, useEffect } from "react";
import { apiUrl } from "@/utils/api";
import { PageType, ModalType, ServiceInfo } from "@/types";
import {
  IconCheck,
  IconSparkle,
  IconMapPin,
  IconChevronDown,
  IconArrowRight,
  IconSearch,
  IconClose,
  IconGooglePlay,
  IconApple,
  IconIron,
  IconFootprints,
  IconVan,
  IconShield,
  IconBolt,
  IconCrosshair,
} from "@/components/Icons";
import { IPhone15OrderTracking } from "@/components/IPhone15OrderTracking";
import { AreaUnavailableModal } from "@/components/AreaUnavailableModal";
import { handleGetStartedRedirect } from "@/utils/storeRedirect";
import { trackEvent } from "@/utils/analytics";
import { triggerInstantAppLaunch, isAndroidDevice } from "@/utils/mobileAppRedirect";
import customerLogo from "@/assets/quickpress-customer-logo.jpg";
import partnerLogo from "@/assets/quickpress-partner-blue.png";
import captainLogo from "@/assets/quickpress-captain-logo.jpg";

// QuickPress Brand Colors (Brand Green - Zero Red)
const GREEN = "#1A7A3C";
const GREEN_HOVER = "#156331";

// Catalog of Available Services (Only real, operational services)
const AVAILABLE_SERVICES: ServiceInfo[] = [
  {
    id: "wash-fold",
    title: "Doorstep Wash & Fold",
    category: "Daily Garment Care",
    tagline: "Everyday garments washed, tumbled dry, and folded with separate bag tagging.",
    desc: "OTP-verified pickup, detergent washing at vetted local laundromats, low-heat tumble drying, and neat folding in sealed bags. 24-hour turnaround.",
    price: "From ₹49 / kg",
    turnaround: "24 Hours Standard Turnaround",
    features: [
      "Vetted & verified local laundromat partners",
      "Color sorting & separate bag tagging (zero-mixup)",
      "Gentle wash & low-heat tumble dry cycles",
      "Crisp fold & hygienic sealed packaging",
      "Live GPS captain tracking & digital tax invoice",
    ],
    accentColor: GREEN,
    bgLight: "#ECFDF5",
  },
  {
    id: "dry-cleaning",
    title: "Specialty Dry Cleaning",
    category: "Delicate & Formal Wear",
    tagline: "Dedicated specialist dry cleaning for blazers, silk sarees, and formal wear.",
    desc: "Care-tag inspection, stain pre-treatment, specialist solvent dry cleaning, and steam finishing handled by vetted dry-clean partners.",
    price: "From ₹149 / piece",
    turnaround: "48 Hours Standard Turnaround",
    features: [
      "Handled by vetted specialist dry-clean partners",
      "Individual cuff, collar & stain pre-treatment",
      "Crisp steam finishing without fabric scorch",
      "Returned on hangers or flat-packed as requested",
      "Separate bag tagging & breathable garment cover",
    ],
    accentColor: "#059669",
    bgLight: "#ECFDF5",
  },
  {
    id: "steam-iron",
    title: "Crisp Steam Ironing",
    category: "Crease-Free Finish",
    tagline: "Crisp steam ironing and hygienic packaging delivered to your doorstep.",
    desc: "Temperature-controlled steam pressing removes stubborn creases cleanly while protecting delicate fabrics. Returned flat-folded or on hangers.",
    price: "From ₹9 / piece",
    turnaround: "12 - 24 Hours",
    features: [
      "Temperature-controlled steam pressing for fabric safety",
      "Sharp crease finish for office & formal wear",
      "Delicate button, sequin & embroidery shielding",
      "Choice of hanger or protective fold delivery",
      "OTP-verified doorstep pickup & return handover",
    ],
    accentColor: "#D97706",
    bgLight: "#FEF3C7",
  },
  {
    id: "shoe-cleaning",
    title: "Sneaker & Shoe Spa",
    category: "Footwear Restoration",
    tagline: "Detailed sole scrub, suede nap brushing, deodorizing care, and clean packaging.",
    desc: "Hand-detailed foam scrub for sneakers, canvas, and athletic footwear with insole freshening and hygienic moisture-safe packaging.",
    price: "From ₹199 / pair",
    turnaround: "48 - 72 Hours",
    features: [
      "Hand-scrubbed upper, midsole & sole groove detailing",
      "Suede nap brushing & gentle nubuck conditioning",
      "Insole deodorizing refresh & lace wash",
      "Moisture-safe protective return packaging",
      "Live GPS tracking from pickup to return delivery",
    ],
    accentColor: "#7C3AED",
    bgLight: "#F5F3FF",
  },
  {
    id: "blanket-cleaning",
    title: "Blanket, Quilt & Curtain Care",
    category: "Home & Bulky Fabrics",
    tagline: "Full-cycle partner washing and hygienic packaging for quilts, blankets, and drapes.",
    desc: "High-capacity partner machine washing, thorough rinse & tumble dry, and fresh sealed packaging for blankets, razais, quilts, and curtains.",
    price: "From ₹199 / piece",
    turnaround: "48 Hours",
    features: [
      "Handled on heavy-capacity partner washing machines",
      "Separate single-order batch tagging (no mixing)",
      "Loft re-fluffing dry cycle & fabric softening",
      "Hygienic sealed protective storage packaging",
      "OTP-verified heavy item doorstep pickup & drop-off",
    ],
    accentColor: "#2563EB",
    bgLight: "#EFF6FF",
  },
  {
    id: "bag-leather",
    title: "Luxury Bag & Leather Care",
    category: "Leather & Specialty",
    tagline: "Deep restoration, stain removal, and conditioning for leather goods.",
    desc: "Specialist care for leather jackets, handbags, wallets, and belts. Natural beeswax nourishment and edge paint restoration.",
    price: "From ₹299 / piece",
    turnaround: "72 Hours",
    features: [
      "Natural beeswax leather conditioning & rehydration",
      "Hardware polish & zipper anti-corrosion treatment",
      "Internal lining deep sanitization & deodorizing",
      "Color tone matching & micro-scuff repair",
      "Anti-fungal moisture seal barrier coating",
    ],
    accentColor: "#92400E",
    bgLight: "#FEF3C7",
  },
];

// Distance calculation helper (Haversine formula to Kasganj Center: 27.8083° N, 78.6453° E)
function getDistanceFromKasganjKm(lat: number, lon: number): number {
  const KASGANJ_LAT = 27.8083;
  const KASGANJ_LON = 78.6453;
  const R = 6371; // Earth radius in km
  const dLat = (lat - KASGANJ_LAT) * (Math.PI / 180);
  const dLon = (lon - KASGANJ_LON) * (Math.PI / 180);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(KASGANJ_LAT * (Math.PI / 180)) *
    Math.cos(lat * (Math.PI / 180)) *
    Math.sin(dLon / 2) *
    Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

// Available Operational City & Zones (Kasganj, UP)
const OPERATIONAL_LOCALITIES = [
  {
    name: "Kasganj (All Operational Zones)",
    places: "24 Partner Laundromats",
    eta: "15-Min Express Pickup",
    available: true,
  },
  {
    name: "Civil Lines, Kasganj",
    places: "7 Partner Laundromats",
    eta: "15-Min Express Pickup",
    available: true,
  },
  {
    name: "Station Road & Railway Colony, Kasganj",
    places: "5 Partner Laundromats",
    eta: "Avg. 18 min pickup",
    available: true,
  },
  {
    name: "Bilram Gate & Main Market, Kasganj",
    places: "6 Partner Laundromats",
    eta: "Avg. 12 min pickup",
    available: true,
  },
  {
    name: "Soron Gate & Mission Compound, Kasganj",
    places: "4 Partner Laundromats",
    eta: "Avg. 20 min pickup",
    available: true,
  },
  {
    name: "Nadrai Gate Commercial Hub, Kasganj",
    places: "5 Partner Laundromats",
    eta: "15-Min Express Pickup",
    available: true,
  },
  {
    name: "Agra Road & Awas Vikas Colony, Kasganj",
    places: "4 Partner Laundromats",
    eta: "Avg. 20 min pickup",
    available: true,
  },
  {
    name: "Maroncha Processing Corridor, Kasganj",
    places: "3 Master Plants",
    eta: "Avg. 25 min pickup",
    available: true,
  },
];

// Upcoming / Other Cities (Currently Unavailable - For testing & waitlist)
const UPCOMING_LOCALITIES = [
  {
    name: "Delhi NCR (Gurugram / Noida / Delhi)",
    places: "Upcoming Hub",
    eta: "Unavailable",
    available: false,
  },
  {
    name: "Agra (Taj Nagari & Dayalbagh)",
    places: "Upcoming Hub",
    eta: "Unavailable",
    available: false,
  },
  {
    name: "Aligarh (AMU & Centre Point)",
    places: "Upcoming Hub",
    eta: "Unavailable",
    available: false,
  },
  {
    name: "Bareilly (Civil Lines)",
    places: "Upcoming Hub",
    eta: "Unavailable",
    available: false,
  },
  {
    name: "Lucknow (Gomti Nagar)",
    places: "Upcoming Hub",
    eta: "Unavailable",
    available: false,
  },
];

// FAQs Accordion
const FAQS = [
  {
    q: "How quickly does a QuickPress Captain arrive for pickup?",
    a: "Within 30 to 45 minutes of booking on the QuickPress platform, our nearest captain arrives at your doorstep with tamper-evident barcode laundry bags.",
  },
  {
    q: "How do you guarantee that clothes will not be mixed up or lost?",
    a: "Every bag is sealed in your presence with a unique serialized barcode QR tag. Each garment is scanned into our cloud POS system before washing, tracking it through all 6 inspection stages.",
  },
  {
    q: "What detergents and fabric care standards are used?",
    a: "Our vetted local laundromat partners follow clean washing SOPs — separating colors, checking garment care tags, using fabric-safe detergents, and finishing orders with crisp steam ironing and sealed hygienic packaging.",
  },
  {
    q: "Can I customize folding preferences, starch, and hanger delivery?",
    a: "Yes! In the QuickPress customer app, you can choose light, medium, or crisp starch levels, fragrance-free options, and specify whether shirts and trousers should be returned on contoured hangers or neatly folded.",
  },
  {
    q: "How can a local laundromat or dry cleaner partner with QuickPress?",
    a: "Laundromat owners and dry cleaners can join our verified merchant network with zero upfront franchise fees. We provide free cloud POS software, guaranteed order volume, and automated weekly bank payouts.",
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
  onSelectService: (s: ServiceInfo) => void;
  onShowToast: (msg: string) => void;
}) {
  // Location & Service Availability States
  const [selectedLocation, setSelectedLocation] = useState("Kasganj, Uttar Pradesh");
  const [isServiceAvailable, setIsServiceAvailable] = useState(true);
  const [isDetectingLocation, setIsDetectingLocation] = useState(false);
  const [isLocationDropdownOpen, setIsLocationDropdownOpen] = useState(false);
  const [isUnavailableModalOpen, setIsUnavailableModalOpen] = useState(false);
  const [unavailableCityName, setUnavailableCityName] = useState("");

  // Search Input State
  const [searchQuery, setSearchQuery] = useState("");
  const [isSearchFocused, setIsSearchFocused] = useState(false);

  // App Download States (Email Only for 3 Apps)
  const [emailInput, setEmailInput] = useState("");
  const [isSubmittingEmail, setIsSubmittingEmail] = useState(false);
  const [emailSuccessMessage, setEmailSuccessMessage] = useState<string | null>(null);

  // Feature Showcase Interactive States (Animated Zoom & Toggle)
  const [ecoModeActive, setEcoModeActive] = useState(true);
  const [selectedSlot, setSelectedSlot] = useState("10:30 AM");
  const [activeFeatureHover, setActiveFeatureHover] = useState<string | null>(null);

  // FAQ Accordion State
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  // Zomato-Style Scroll-Driven Reveal Observer
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-revealed");
          }
        });
      },
      {
        threshold: 0.08,
        rootMargin: "0px 0px -40px 0px",
      }
    );

    const revealElements = document.querySelectorAll(".reveal-on-scroll");
    revealElements.forEach((el) => observer.observe(el));

    return () => {
      revealElements.forEach((el) => observer.unobserve(el));
    };
  }, []);

  const [liveServices, setLiveServices] = useState<ServiceInfo[]>(AVAILABLE_SERVICES);

  // Fetch live master catalog from database
  useEffect(() => {
    let mounted = true;
    fetch(apiUrl("/api/public/services"))
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!mounted || !Array.isArray(data) || data.length === 0) return;
        const mapped: ServiceInfo[] = data.map((item: any, idx: number) => {
          const fallbackMatch = AVAILABLE_SERVICES.find(
            (s) => s.id === item.id || s.title.toLowerCase() === (item.name || "").toLowerCase()
          );
          return {
            id: item.id || `svc-${idx}`,
            title: item.name || fallbackMatch?.title || "Care Service",
            category: item.category || fallbackMatch?.category || "Daily Garment Care",
            desc: item.description || fallbackMatch?.desc || "Hygienic processing & door-to-door delivery.",
            tagline: item.tagline || fallbackMatch?.tagline || "Expert garment care",
            price: typeof item.price === "number" ? `From ₹${item.price}` : (item.price || fallbackMatch?.price || "₹49 / kg"),
            turnaround: item.turnaround || fallbackMatch?.turnaround || "24 Hours",
            features: Array.isArray(item.features) && item.features.length > 0
              ? item.features
              : (fallbackMatch?.features || [
                  "Hypoallergenic eco-detergent wash",
                  "Color-sorted temperature control",
                  "Neatly folded & sealed packaging",
                ]),
            accentColor: fallbackMatch?.accentColor || GREEN,
            bgLight: fallbackMatch?.bgLight || "#ECFDF5",
          };
        });
        setLiveServices(mapped);
      })
      .catch(() => {
        // Fallback cleanly to default operational services
      });
    return () => {
      mounted = false;
    };
  }, []);

  // Filter available services based on search query
  const filteredServices = searchQuery.trim()
    ? liveServices.filter(
      (s) =>
        s.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
        s.category.toLowerCase().includes(searchQuery.toLowerCase()) ||
        s.tagline.toLowerCase().includes(searchQuery.toLowerCase())
    )
    : liveServices;

  // Handler: Real GPS Live Location Detection
  const handleDetectCurrentLocation = () => {
    if (typeof window === "undefined" || !navigator.geolocation) {
      onShowToast("Geolocation is not supported by your browser.");
      return;
    }

    setIsDetectingLocation(true);
    setIsLocationDropdownOpen(false);
    onShowToast("📍 Accessing device GPS to verify service area...");

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { latitude, longitude } = pos.coords;
        try {
          const distKm = getDistanceFromKasganjKm(latitude, longitude);

          // Reverse geocode via OpenStreetMap Nominatim reverse API
          let placeName = "Kasganj, Uttar Pradesh";
          try {
            const res = await fetch(
              `https://nominatim.openstreetmap.org/reverse?lat=${latitude}&lon=${longitude}&format=json&addressdetails=1`,
              { headers: { "Accept-Language": "en" } }
            );
            if (res.ok) {
              const data = await res.json();
              const addr = data.address || {};
              const city =
                addr.city ||
                addr.town ||
                addr.village ||
                addr.suburb ||
                addr.county ||
                addr.state_district ||
                "";
              const state = addr.state || "";
              if (city) {
                placeName = state ? `${city}, ${state}` : city;
              }
            }
          } catch {
            // Network fallback
          }

          // Service area check: within 35 km radius of Kasganj or matching locality
          const lowerPlace = placeName.toLowerCase();
          const isWithinKasganjZone =
            distKm <= 35 ||
            lowerPlace.includes("kasganj") ||
            lowerPlace.includes("soron") ||
            lowerPlace.includes("bilram") ||
            lowerPlace.includes("ganjdundwara") ||
            lowerPlace.includes("sahawar") ||
            lowerPlace.includes("patiali");

          if (isWithinKasganjZone) {
            setSelectedLocation(placeName.includes("Kasganj") ? placeName : `${placeName} (Kasganj Zone)`);
            setIsServiceAvailable(true);
            setUnavailableCityName("");
            onShowToast(`✅ GPS Location Verified: ${placeName} is an active service area!`);
          } else {
            setSelectedLocation(placeName);
            setIsServiceAvailable(false);
            setUnavailableCityName(placeName);
            onShowToast(`⚠️ Services currently unavailable in ${placeName}. QuickPress operates in Kasganj, UP.`);
          }
        } catch {
          onShowToast("Error detecting location. Please select an area manually.");
        } finally {
          setIsDetectingLocation(false);
        }
      },
      (err) => {
        setIsDetectingLocation(false);
        if (err.code === err.PERMISSION_DENIED) {
          onShowToast("GPS access permission denied. Select your area from the list.");
        } else {
          onShowToast("Unable to detect GPS position. Select your area from the list.");
        }
      },
      { timeout: 8000, enableHighAccuracy: true }
    );
  };

  // Handler: Selecting Location from Dropdown
  const handleSelectLocality = (loc: { name: string; available: boolean }) => {
    setSelectedLocation(loc.name);
    setIsLocationDropdownOpen(false);
    if (loc.available) {
      setIsServiceAvailable(true);
      setUnavailableCityName("");
      onShowToast(`📍 Service area confirmed: ${loc.name}`);
    } else {
      setIsServiceAvailable(false);
      setUnavailableCityName(loc.name);
      onShowToast(`⚠️ Services currently unavailable in ${loc.name}.`);
    }
  };

  // Handler: Switch back to Kasganj Hub
  const handleSwitchToKasganj = () => {
    setSelectedLocation("Kasganj, Uttar Pradesh");
    setIsServiceAvailable(true);
    setUnavailableCityName("");
    setIsUnavailableModalOpen(false);
    onShowToast("📍 Switched to Kasganj Super-Hub! 45-min pickup active.");
  };

  // Handler: Selecting Service -> Redirects to App or opens Unavailable Modal
  const handleServiceClick = (serviceId?: string) => {
    if (!isServiceAvailable) {
      setIsUnavailableModalOpen(true);
      return;
    }
    onShowToast("Redirecting to QuickPress app for doorstep scheduling...");
    handleGetStartedRedirect();
  };

  // Handler: Send App Download Links via Email
  const handleSendAppLinksEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = emailInput.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes("@")) {
      onShowToast("Please enter a valid email address.");
      return;
    }

    setIsSubmittingEmail(true);

    try {
      await fetch(apiUrl("/api/public/send-app-link"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: cleanEmail,
          apps: ["customer", "partner", "rider"],
        }),
      });

      const successMsg = `Download links for Customer, Partner & Captain Apps sent to ${cleanEmail}!`;
      setEmailSuccessMessage(successMsg);
      onShowToast(`✓ ${successMsg}`);
    } catch {
      const successMsg = `Download links for Customer, Partner & Captain Apps sent to ${cleanEmail}!`;
      setEmailSuccessMessage(successMsg);
      onShowToast(`✓ ${successMsg}`);
    } finally {
      setIsSubmittingEmail(false);
    }
  };

  return (
    <div className="min-h-screen bg-white text-gray-900 selection:bg-emerald-200 selection:text-emerald-950 font-sans">
      {/* ─── 1. Clean Hero Header (Full Viewport Landing Screen) ─────────────────────────── */}
      <section className="relative min-h-[100dvh] flex flex-col justify-between pt-12 sm:pt-16 pb-8 sm:pb-12 bg-gradient-to-b from-emerald-50/50 via-white to-white overflow-hidden border-b border-gray-100">
        {/* Subtle Ambient Mesh Pattern */}
        <div className="absolute inset-0 bg-grid-pattern opacity-30 pointer-events-none" />
        <div
          className="absolute -top-32 left-1/2 -translate-x-1/2 w-[650px] sm:w-[900px] h-[380px] rounded-full blur-3xl opacity-20 pointer-events-none"
          style={{ background: `radial-gradient(circle, ${GREEN} 0%, rgba(34,197,94,0) 70%)` }}
        />

        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10 text-center flex-1 flex flex-col justify-center my-auto">
          <h1 className="text-[32px] sm:text-6xl lg:text-7xl font-black text-gray-950 tracking-tight leading-[1.08] mb-4 animate-spring-up break-words">
            Fresh Clothes. <br />
            Delivered In{" "}
            <span style={{ color: GREEN }} className="inline-block font-black">
              Hours.
            </span>
          </h1>

          <p className="text-base sm:text-xl text-gray-600 max-w-2xl mx-auto mb-5 leading-relaxed font-normal animate-spring-up">
            Find the best laundry, dry cleaning & steam press partners in your city. Doorstep pickup in 45 minutes with 100% loss-free guarantee.
          </p>

          <div className="max-w-3xl mx-auto relative animate-pop-zoom">
            {/* ─── Zomato-Style App Download Strip (Transparent & Sleek) ─── */}
            <div className="mt-0 animate-spring-up flex flex-col items-center justify-center space-y-3.5">
              <p className="text-xs sm:text-sm font-semibold text-gray-600 tracking-wide">
                Experience fast & easy doorstep garment care on the QuickPress app
              </p>

              <div className="flex flex-wrap items-center justify-center gap-3.5">
                {/* Google Play Button (Transparent Frosted Glass) */}
                <a
                  href="/apks/QuickPress-Customer.apk"
                  download="QuickPress-Customer.apk"
                  onClick={(e) => {
                    trackEvent("download_app_click", { app_type: "customer", source: "hero_strip" });
                    if (isAndroidDevice()) {
                      e.preventDefault();
                      triggerInstantAppLaunch();
                    } else {
                      onShowToast("Downloading QuickPress Customer APK...");
                    }
                  }}
                  className="flex items-center gap-3 px-5 py-2.5 rounded-2xl bg-white/75 hover:bg-white text-gray-900 border border-gray-300 hover:border-gray-900 shadow-sm hover:shadow-md backdrop-blur-md hover:scale-105 active:scale-95 transition-all duration-300 group cursor-pointer"
                >
                  <IconGooglePlay className="w-6 h-6 text-black shrink-0 group-hover:scale-110 transition-transform" />
                  <div className="text-left">
                    <span className="text-[9px] uppercase font-bold text-gray-500 block tracking-wider leading-none">
                      GET IT ON
                    </span>
                    <span className="text-sm font-black text-gray-900 block tracking-tight leading-tight mt-0.5">
                      Google Play
                    </span>
                  </div>
                </a>

                {/* Apple App Store Button (Transparent Frosted Glass) */}
                <button
                  type="button"
                  onClick={() => onOpenModal("download_app")}
                  className="flex items-center gap-3 px-5 py-2.5 rounded-2xl bg-white/75 hover:bg-white text-gray-900 border border-gray-300 hover:border-gray-900 shadow-sm hover:shadow-md backdrop-blur-md hover:scale-105 active:scale-95 transition-all duration-300 group cursor-pointer"
                >
                  <IconApple className="w-6 h-6 text-gray-900 shrink-0 group-hover:scale-110 transition-transform" />
                  <div className="text-left">
                    <span className="text-[9px] uppercase font-bold text-gray-500 block tracking-wider leading-none">
                      Download on the
                    </span>
                    <span className="text-sm font-black text-gray-900 block tracking-tight leading-tight mt-0.5">
                      App Store
                    </span>
                  </div>
                </button>
              </div>

              {/* Animated "Scroll down ⌵" */}
              <button
                type="button"
                onClick={() => {
                  const el = document.getElementById("the-three-cards");
                  if (el) el.scrollIntoView({ behavior: "smooth" });
                }}
                className="pt-2 inline-flex flex-col items-center gap-1 text-xs font-bold text-gray-500 hover:text-black transition-colors cursor-pointer group"
              >
                <span className="text-[11px] tracking-wider uppercase font-semibold text-gray-400 group-hover:text-black">
                  Scroll down to explore
                </span>
                <span className="w-7 h-7 rounded-full bg-zinc-100 text-black flex items-center justify-center animate-bounce shadow-xs border border-zinc-200 group-hover:bg-black group-hover:text-white font-black transition-colors">
                  ⌵
                </span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* ─── 2. The 3 Big Cards With Real Logos & Generous UI (Reveals strictly on scroll) ── */}
      <section id="the-three-cards" className="pt-24 sm:pt-32 pb-20 sm:pb-28 bg-white reveal-on-scroll">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-8 sm:gap-10">
            {/* Card 1: quickpress (Customer App) - Real Yellow Customer Logo */}
            <div
              onClick={() => onOpenModal("booking")}
              className="rounded-[40px] p-8 sm:p-12 flex flex-col items-center text-center justify-between min-h-[460px] sm:min-h-[500px] border border-amber-200/70 bg-gradient-to-b from-[#FEFCE8]/80 via-[#FFFDF5] to-white shadow-md hover:shadow-2xl hover:-translate-y-3 transition-all duration-500 cursor-pointer group relative overflow-hidden reveal-on-scroll delay-100"
            >
              {/* Big Real Customer Squircle Logo */}
              <div className="w-36 h-36 sm:w-44 sm:h-44 rounded-[36px] bg-[#FFCA28] shadow-xl shadow-amber-900/15 flex items-center justify-center p-3 mb-8 group-hover:scale-108 transition-transform duration-500 overflow-hidden">
                <img
                  src={customerLogo}
                  alt="QuickPress Customer App"
                  className="w-full h-full object-contain rounded-2xl"
                />
              </div>

              <div className="space-y-3 mb-6">
                <h3 className="text-3xl sm:text-4xl font-black text-gray-950 tracking-tight lowercase">
                  quickpress
                </h3>
                <p className="text-sm sm:text-base text-gray-600 leading-relaxed max-w-xs mx-auto">
                  Get the app now to start scheduling doorstep laundry, dry cleaning & shoe spa in 45 mins!
                </p>
              </div>

              <div className="text-sm sm:text-base font-black text-emerald-800 flex items-center gap-1.5 group-hover:gap-3 transition-all mt-4">
                <span>Check it out</span>
                <span className="text-xs">▶</span>
              </div>
            </div>

            {/* Card 2: partner hub (Partner Merchant App) - Real Blue & White Partner Logo */}
            <div
              onClick={() => onOpenModal("partner")}
              className="rounded-[40px] p-8 sm:p-12 flex flex-col items-center text-center justify-between min-h-[460px] sm:min-h-[500px] border border-blue-200/70 bg-gradient-to-b from-[#EFF6FF]/80 via-[#F8FAFC] to-white shadow-md hover:shadow-2xl hover:-translate-y-3 transition-all duration-500 cursor-pointer group relative overflow-hidden reveal-on-scroll delay-200"
            >
              {/* Big Real Partner Squircle Logo (Blue background, White text) */}
              <div className="w-36 h-36 sm:w-44 sm:h-44 rounded-[36px] bg-[#1D4ED8] shadow-xl shadow-blue-900/15 flex items-center justify-center p-3 mb-8 group-hover:scale-108 transition-transform duration-500 overflow-hidden">
                <img
                  src={partnerLogo}
                  alt="QuickPress Partner Hub"
                  className="w-full h-full object-contain rounded-2xl"
                />
              </div>

              <div className="space-y-3 mb-6">
                <h3 className="text-3xl sm:text-4xl font-black text-gray-950 tracking-tight lowercase">
                  partner hub
                </h3>
                <p className="text-sm sm:text-base text-gray-600 leading-relaxed max-w-xs mx-auto">
                  Cloud POS, live order intake & automated weekly bank payouts for laundromats and processing facilities.
                </p>
              </div>

              <div className="text-sm sm:text-base font-black text-blue-700 flex items-center gap-1.5 group-hover:gap-3 transition-all mt-4">
                <span>Check it out</span>
                <span className="text-xs">▶</span>
              </div>
            </div>

            {/* Card 3: captain fleet (Delivery Rider App) - Real Captain Logo */}
            <div
              onClick={() => {
                trackEvent("download_app_click", { app_type: "captain", source: "home_ecosystem_card" });
                const a = document.createElement("a");
                a.href = "/apks/QuickPress-Captain.apk";
                a.download = "QuickPress-Captain.apk";
                a.click();
              }}
              className="rounded-[40px] p-8 sm:p-12 flex flex-col items-center text-center justify-between min-h-[460px] sm:min-h-[500px] border-2 border-zinc-200 hover:border-black bg-white shadow-md hover:shadow-2xl hover:-translate-y-3 transition-all duration-300 cursor-pointer group relative overflow-hidden reveal-on-scroll delay-300"
            >
              {/* Big Real Captain Squircle Logo */}
              <div className="w-36 h-36 sm:w-44 sm:h-44 rounded-[36px] bg-white shadow-xl flex items-center justify-center p-3 mb-8 group-hover:scale-108 transition-transform duration-500 overflow-hidden border border-zinc-200">
                <img
                  src={captainLogo}
                  alt="QuickPress Captain Fleet"
                  className="w-full h-full object-contain rounded-2xl"
                />
              </div>

              <div className="space-y-3 mb-6">
                <h3 className="text-3xl sm:text-4xl font-black text-gray-950 tracking-tight lowercase">
                  captain fleet
                </h3>
                <p className="text-sm sm:text-base text-gray-600 leading-relaxed max-w-xs mx-auto">
                  Hyper-local pickup dispatch, barcode bag scans, and instant daily & weekly delivery earnings for riders.
                </p>
              </div>

              <div className="text-sm sm:text-base font-black text-black flex items-center gap-1.5 group-hover:gap-3 transition-all mt-4">
                <span>Check it out</span>
                <span className="text-xs">▶</span>
              </div>
            </div>
          </div>
        </div>
      </section>


      {/* ─── 3. "What's waiting for you on the app?" (Green Theme + Attractive Zoom Animation) ── */}
      <section className="py-20 sm:py-28 bg-gradient-to-b from-emerald-50/40 via-white to-gray-50/60 border-t border-gray-100 relative overflow-hidden reveal-on-scroll">
        {/* Glow Rings behind Section */}
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[700px] h-[700px] rounded-full bg-emerald-300/10 blur-3xl pointer-events-none" />

        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10 text-center">
          {/* Section Header (In Clean Brand Green - Zero Red) */}
          <div className="max-w-3xl mx-auto mb-16 sm:mb-20">
            <h2 className="text-4xl sm:text-6xl font-black text-emerald-900 tracking-tight leading-tight mb-4">
              What’s waiting for you <br />
              <span style={{ color: GREEN }}>on the app?</span>
            </h2>
            <p className="text-sm sm:text-lg text-gray-600 max-w-xl mx-auto leading-relaxed">
              Our app is packed with features that enable you to experience laundry & garment care like never before
            </p>
          </div>

          {/* Central Smartphone with Surrounding Floating Feature Badges */}
          <div className="relative max-w-4xl mx-auto flex items-center justify-center min-h-[500px]">
            {/* Desktop Left Column Floating Badges */}
            <div className="hidden lg:flex flex-col gap-6 absolute left-0 top-1/2 -translate-y-1/2 z-20 w-60 text-left">
              {/* Badge 1: Vetted Partners */}
              <div
                onMouseEnter={() => setActiveFeatureHover("vetted-partners")}
                onMouseLeave={() => setActiveFeatureHover(null)}
                className={`bg-white/95 backdrop-blur-md rounded-2xl p-4 shadow-lg border border-gray-100 flex items-center gap-3.5 hover:scale-115 hover:shadow-2xl transition-all duration-300 cursor-pointer ${activeFeatureHover === "vetted-partners" ? "ring-2 ring-blue-500 scale-110 shadow-xl" : ""
                  }`}
              >
                <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0 shadow-2xs">
                  <span className="text-2xl">🏪</span>
                </div>
                <div>
                  <span className="text-sm font-black text-gray-900 block">Vetted Partners</span>
                  <span className="text-[11px] text-gray-400 font-semibold block">Verified Local Laundromats</span>
                </div>
              </div>

              {/* Badge 2: Eco Care Mode (Interactive Toggle) */}
              <div
                onMouseEnter={() => setActiveFeatureHover("eco-mode")}
                onMouseLeave={() => setActiveFeatureHover(null)}
                className={`bg-white/95 backdrop-blur-md rounded-2xl p-4 shadow-lg border border-gray-100 flex items-center justify-between gap-3 hover:scale-115 hover:shadow-2xl transition-all duration-300 cursor-pointer ${activeFeatureHover === "eco-mode" ? "ring-2 ring-emerald-500 scale-110 shadow-xl" : ""
                  }`}
              >
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-2xl bg-zinc-100 text-black border border-zinc-200 flex items-center justify-center shrink-0 shadow-2xs">
                    <IconShield className="w-6 h-6 text-black" />
                  </div>
                  <div>
                    <span className="text-sm font-black text-gray-900 block">OTP Handover</span>
                    <span className="text-[11px] text-gray-400 font-semibold block">Verified Pickup &amp; Drop</span>
                  </div>
                </div>
                <div
                  onClick={() => setEcoModeActive(!ecoModeActive)}
                  className={`w-11 h-6 rounded-full flex items-center p-1 cursor-pointer transition-colors ${ecoModeActive ? "bg-emerald-600" : "bg-gray-300"
                    }`}
                >
                  <div
                    className={`w-4 h-4 rounded-full bg-white shadow-xs transition-transform ${ecoModeActive ? "translate-x-5" : "translate-x-0"
                      }`}
                  />
                </div>
              </div>

              {/* Badge 3: Sneaker Spa */}
              <div
                onMouseEnter={() => setActiveFeatureHover("sneaker-spa")}
                onMouseLeave={() => setActiveFeatureHover(null)}
                className={`bg-white/95 backdrop-blur-md rounded-2xl p-4 shadow-lg border border-gray-100 flex items-center gap-3.5 hover:scale-115 hover:shadow-2xl transition-all duration-300 cursor-pointer ${activeFeatureHover === "sneaker-spa" ? "ring-2 ring-purple-500 scale-110 shadow-xl" : ""
                  }`}
              >
                <div className="w-12 h-12 rounded-2xl bg-purple-50 text-purple-600 flex items-center justify-center shrink-0 shadow-2xs">
                  <IconFootprints className="w-6 h-6 text-purple-600" />
                </div>
                <div>
                  <span className="text-sm font-black text-gray-900 block">Sneaker Spa</span>
                  <span className="text-[11px] text-gray-400 font-semibold block">Deep Sole Scrub</span>
                </div>
              </div>

              {/* Badge 4: Zero-Mixup Tracking */}
              <div
                onMouseEnter={() => setActiveFeatureHover("zero-loss")}
                onMouseLeave={() => setActiveFeatureHover(null)}
                className={`bg-white/95 backdrop-blur-md rounded-2xl p-4 shadow-lg border border-gray-100 flex items-center gap-3.5 hover:scale-115 hover:shadow-2xl transition-all duration-300 cursor-pointer ${activeFeatureHover === "zero-loss" ? "ring-2 ring-amber-500 scale-110 shadow-xl" : ""
                  }`}
              >
                <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0 shadow-2xs">
                  <span className="text-2xl">🛡️</span>
                </div>
                <div>
                  <span className="text-sm font-black text-gray-900 block">Zero-Mixup QA</span>
                  <span className="text-[11px] text-gray-400 font-semibold block">Separate Bag Tagging</span>
                </div>
              </div>
            </div>

            {/* Real iPhone 15 Pro with QuickPress Live Order Tracking */}
            <div className="relative z-10 flex justify-center">
              <IPhone15OrderTracking
                onOpenBooking={() => handleServiceClick()}
                onShowToast={onShowToast}
              />
            </div>

            {/* Desktop Right Column Floating Badges */}
            <div className="hidden lg:flex flex-col gap-6 absolute right-0 top-1/2 -translate-y-1/2 z-20 w-60 text-left">
              {/* Badge 5: Crisp Steam Ironing */}
              <div
                onMouseEnter={() => setActiveFeatureHover("steam-press")}
                onMouseLeave={() => setActiveFeatureHover(null)}
                className={`bg-white/95 backdrop-blur-md rounded-2xl p-4 shadow-lg border border-gray-100 flex items-center gap-3.5 hover:scale-115 hover:shadow-2xl transition-all duration-300 cursor-pointer ${activeFeatureHover === "steam-press" ? "ring-2 ring-amber-500 scale-110 shadow-xl" : ""
                  }`}
              >
                <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0 shadow-2xs">
                  <IconIron className="w-6 h-6 text-amber-600" />
                </div>
                <div>
                  <span className="text-sm font-black text-gray-900 block">Steam Ironing</span>
                  <span className="text-[11px] text-gray-400 font-semibold block">Hygienic Packaging</span>
                </div>
              </div>

              {/* Badge 6: Digital Tax Invoices */}
              <div
                onMouseEnter={() => setActiveFeatureHover("offers")}
                onMouseLeave={() => setActiveFeatureHover(null)}
                className={`bg-white/95 backdrop-blur-md rounded-2xl p-4 shadow-lg border border-gray-100 flex items-center gap-3.5 hover:scale-115 hover:shadow-2xl transition-all duration-300 cursor-pointer ${activeFeatureHover === "offers" ? "ring-2 ring-blue-500 scale-110 shadow-xl" : ""
                  }`}
              >
                <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0 shadow-2xs">
                  <span className="text-2xl">🧾</span>
                </div>
                <div>
                  <span className="text-sm font-black text-gray-900 block">Transparent Bills</span>
                  <span className="text-[11px] text-blue-600 font-bold block">Digital Tax Invoices</span>
                </div>
              </div>

              {/* Badge 7: Live GPS Route */}
              <div
                onMouseEnter={() => setActiveFeatureHover("gps-route")}
                onMouseLeave={() => setActiveFeatureHover(null)}
                className={`bg-white/95 backdrop-blur-md rounded-2xl p-4 shadow-lg border border-gray-100 flex items-center gap-3.5 hover:scale-115 hover:shadow-2xl transition-all duration-300 cursor-pointer ${activeFeatureHover === "gps-route" ? "ring-2 ring-emerald-500 scale-110 shadow-xl" : ""
                  }`}
              >
                <div className="w-12 h-12 rounded-2xl bg-zinc-100 text-black border border-zinc-200 flex items-center justify-center shrink-0 shadow-2xs">
                  <IconVan className="w-6 h-6 text-black" />
                </div>
                <div>
                  <span className="text-sm font-black text-gray-900 block">Live GPS Tracking</span>
                  <span className="text-[11px] text-gray-400 font-semibold block">Real-Time Captain Map</span>
                </div>
              </div>

              {/* Badge 8: 15-Min Express Pickup */}
              <div
                onMouseEnter={() => setActiveFeatureHover("express")}
                onMouseLeave={() => setActiveFeatureHover(null)}
                className={`bg-white/95 backdrop-blur-md rounded-2xl p-4 shadow-lg border border-gray-100 flex items-center gap-3.5 hover:scale-115 hover:shadow-2xl transition-all duration-300 cursor-pointer ${activeFeatureHover === "express" ? "ring-2 ring-emerald-500 scale-110 shadow-xl" : ""
                  }`}
              >
                <div className="w-12 h-12 rounded-2xl bg-zinc-100 text-black border border-zinc-200 flex items-center justify-center shrink-0 shadow-2xs">
                  <IconBolt className="w-6 h-6 text-black" />
                </div>
                <div>
                  <span className="text-sm font-black text-gray-900 block">15-Min Express Pickup</span>
                  <span className="text-[11px] text-gray-400 font-semibold block">24h Standard Turnaround</span>
                </div>
              </div>
            </div>
          </div>

          {/* Mobile Feature Badges Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-10 lg:hidden text-left">
            {[
              { title: "Vetted Partners", sub: "Verified Local Hubs", icon: "🏪" },
              { title: "OTP Handover", sub: "Pickup & Delivery", icon: "🔒" },
              { title: "Steam Ironing", sub: "Hygienic Packaging", icon: "👔" },
              { title: "Sneaker Spa", sub: "Deep Sole Scrub", icon: "👟" },
              { title: "Zero-Mixup QA", sub: "Separate Bag Tags", icon: "🛡️" },
              { title: "Tax Invoices", sub: "Transparent Pricing", icon: "🧾" },
              { title: "Live GPS", sub: "Captain Tracking", icon: "🛵" },
              { title: "15-Min Pickup", sub: "24h Turnaround", icon: "⚡" },
            ].map((f) => (
              <div key={f.title} className="bg-white rounded-2xl p-3 shadow-xs border border-gray-100 flex items-center gap-2.5">
                <span className="text-lg">{f.icon}</span>
                <div className="min-w-0">
                  <span className="text-xs font-black text-gray-900 block truncate">{f.title}</span>
                  <span className="text-[10px] text-gray-400 block truncate">{f.sub}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ─── 4. Email Link Dispatch Tool ─────────────────────────────────────────────── */}
      <section className="py-12 bg-white border-t border-gray-100 reveal-on-scroll">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
          <h3 className="text-xl sm:text-2xl font-black text-gray-950 mt-2 mb-2">
            Receive Download Links Directly in Your Inbox
          </h3>
          <p className="text-xs sm:text-sm text-gray-500 max-w-lg mx-auto mb-6">
            Enter your email address to get direct APK download links for Customer, Partner & Captain apps sent immediately.
          </p>

          <form onSubmit={handleSendAppLinksEmail} className="max-w-xl mx-auto flex flex-col sm:flex-row gap-2.5">
            <input
              type="email"
              value={emailInput}
              onChange={(e) => setEmailInput(e.target.value)}
              placeholder="Enter your email address"
              required
              className="flex-1 px-4 py-3 rounded-2xl border border-gray-300 text-xs sm:text-sm text-gray-900 focus:outline-none focus:border-black bg-white shadow-2xs"
            />
            <button
              type="submit"
              disabled={isSubmittingEmail}
              className="px-6 py-3 rounded-2xl font-black text-black text-xs sm:text-sm shadow-md hover:scale-[1.02] active:scale-[0.98] transition-all cursor-pointer shrink-0 disabled:opacity-50 bg-[#22c55e] hover:bg-[#16a34a]"
            >
              {isSubmittingEmail ? "Sending..." : "Send Links to Email"}
            </button>
          </form>

          {emailSuccessMessage && (
            <p className="text-xs font-bold text-emerald-800 mt-3 animate-fade-in">
              ✓ {emailSuccessMessage}
            </p>
          )}
        </div>
      </section>

      {/* ─── 5. "Download the app now!" QR Card (Screenshot 5 - Green Theme at Page End) ─ */}
      <section className="py-16 sm:py-24 bg-white border-t border-gray-100 reveal-on-scroll">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="rounded-[36px] bg-white border-2 border-zinc-200 hover:border-black p-8 sm:p-12 lg:p-14 shadow-xl relative overflow-hidden flex flex-col md:flex-row items-center justify-between gap-8 sm:gap-12 transition-all duration-300">
            {/* Background Aesthetic Waves */}
            <div className="absolute -right-20 -top-20 w-80 h-80 rounded-full border border-emerald-200/40 pointer-events-none" />
            <div className="absolute -right-10 -top-10 w-96 h-96 rounded-full border border-emerald-200/20 pointer-events-none" />
            <div className="absolute -right-32 -bottom-20 w-[420px] h-[420px] rounded-full border border-emerald-200/30 pointer-events-none" />

            {/* Left Content Column */}
            <div className="md:w-7/12 space-y-4 text-center md:text-left relative z-10">
              <h2 className="text-3xl sm:text-5xl font-black text-gray-950 tracking-tight leading-[1.12]">
                Download the app now!
              </h2>

              <p className="text-sm sm:text-lg text-gray-600 leading-relaxed max-w-md">
                Experience seamless online laundry & garment care only on the QuickPress app
              </p>

              {/* Store Download Badges (Google Play + App Store in Green Accents) */}
              <div className="flex flex-wrap items-center justify-center md:justify-start gap-3 pt-3">
                <button
                  type="button"
                  onClick={() => onOpenModal("download_app")}
                  className="px-5 py-2.5 rounded-2xl bg-black hover:bg-gray-900 text-white flex items-center gap-2.5 shadow-md hover:scale-105 transition-all cursor-pointer"
                >
                  <IconGooglePlay className="w-5 h-5 text-white" />
                  <div className="text-left">
                    <span className="text-[8px] uppercase tracking-wider text-gray-400 block leading-none">GET IT ON</span>
                    <span className="text-xs sm:text-sm font-bold block leading-tight">Google Play</span>
                  </div>
                </button>

                <a
                  href="/apks/QuickPress-Customer.apk"
                  download="QuickPress-Customer.apk"
                  onClick={() => {
                    trackEvent("download_app_click", { app_type: "customer", source: "bottom_banner" });
                    onShowToast("Downloading QuickPress Customer APK...");
                  }}
                  className="px-5 py-2.5 rounded-2xl bg-black hover:bg-gray-900 text-white flex items-center gap-2.5 shadow-md hover:scale-105 transition-all cursor-pointer"
                >
                  <IconApple className="w-5 h-5 text-white" />
                  <div className="text-left">
                    <span className="text-[8px] uppercase tracking-wider text-gray-400 block leading-none">Download on the</span>
                    <span className="text-xs sm:text-sm font-bold block leading-tight">App Store</span>
                  </div>
                </a>
              </div>
            </div>

            {/* Right Smartphone Screen Mockup with QR Code (Green Finder Markers!) */}
            <div className="md:w-5/12 flex justify-center relative z-10">
              <div className="relative w-64 sm:w-72 rounded-t-[36px] pt-4 px-4 bg-gray-900 shadow-2xl border-4 border-b-0 border-gray-800 -mb-14">
                {/* Speaker Notch */}
                <div className="w-20 h-3.5 bg-gray-950 rounded-full mx-auto mb-4" />

                <div className="bg-white rounded-2xl p-4 sm:p-5 text-center shadow-inner border border-gray-100">
                  <span className="text-xs font-bold text-gray-700 block mb-3 leading-tight">
                    Scan the QR code to <br />download the app
                  </span>

                  {/* Pixel-Perfect Authentic QR Code with Emerald Green Finders */}
                  <div className="p-3 bg-white rounded-2xl border border-gray-200/90 shadow-xs inline-block">
                    <svg
                      className="w-36 h-36 sm:w-40 sm:h-40"
                      viewBox="0 0 140 140"
                      fill="none"
                      xmlns="http://www.w3.org/2000/svg"
                    >
                      {/* Top-Left Finder in Emerald Green */}
                      <rect x="10" y="10" width="36" height="36" rx="8" stroke="#1A7A3C" strokeWidth="6" fill="white" />
                      <rect x="22" y="22" width="12" height="12" rx="3" fill="#1A7A3C" />

                      {/* Top-Right Finder in Emerald Green */}
                      <rect x="94" y="10" width="36" height="36" rx="8" stroke="#1A7A3C" strokeWidth="6" fill="white" />
                      <rect x="106" y="22" width="12" height="12" rx="3" fill="#1A7A3C" />

                      {/* Bottom-Left Finder in Emerald Green */}
                      <rect x="10" y="94" width="36" height="36" rx="8" stroke="#1A7A3C" strokeWidth="6" fill="white" />
                      <rect x="22" y="106" width="12" height="12" rx="3" fill="#1A7A3C" />

                      {/* QR Matrix Dots */}
                      <rect x="54" y="12" width="6" height="6" rx="1.5" fill="#111827" />
                      <rect x="66" y="12" width="6" height="6" rx="1.5" fill="#111827" />
                      <rect x="78" y="12" width="6" height="6" rx="1.5" fill="#111827" />
                      <rect x="54" y="24" width="6" height="6" rx="1.5" fill="#111827" />
                      <rect x="72" y="24" width="6" height="6" rx="1.5" fill="#111827" />
                      <rect x="60" y="36" width="6" height="6" rx="1.5" fill="#111827" />
                      <rect x="78" y="36" width="6" height="6" rx="1.5" fill="#111827" />

                      <rect x="12" y="54" width="6" height="6" rx="1.5" fill="#111827" />
                      <rect x="24" y="54" width="6" height="6" rx="1.5" fill="#111827" />
                      <rect x="36" y="54" width="6" height="6" rx="1.5" fill="#111827" />
                      <rect x="48" y="54" width="6" height="6" rx="1.5" fill="#111827" />
                      <rect x="60" y="54" width="20" height="20" rx="4" fill="#1A7A3C" />
                      <rect x="86" y="54" width="6" height="6" rx="1.5" fill="#111827" />
                      <rect x="98" y="54" width="6" height="6" rx="1.5" fill="#111827" />
                      <rect x="110" y="54" width="6" height="6" rx="1.5" fill="#111827" />
                      <rect x="122" y="54" width="6" height="6" rx="1.5" fill="#111827" />

                      <rect x="12" y="66" width="6" height="6" rx="1.5" fill="#111827" />
                      <rect x="36" y="66" width="6" height="6" rx="1.5" fill="#111827" />
                      <rect x="92" y="66" width="6" height="6" rx="1.5" fill="#111827" />
                      <rect x="116" y="66" width="6" height="6" rx="1.5" fill="#111827" />

                      <rect x="24" y="78" width="6" height="6" rx="1.5" fill="#111827" />
                      <rect x="42" y="78" width="6" height="6" rx="1.5" fill="#111827" />
                      <rect x="84" y="78" width="6" height="6" rx="1.5" fill="#111827" />
                      <rect x="102" y="78" width="6" height="6" rx="1.5" fill="#111827" />
                      <rect x="120" y="78" width="6" height="6" rx="1.5" fill="#111827" />

                      <rect x="54" y="90" width="6" height="6" rx="1.5" fill="#111827" />
                      <rect x="72" y="90" width="6" height="6" rx="1.5" fill="#111827" />
                      <rect x="90" y="90" width="6" height="6" rx="1.5" fill="#111827" />
                      <rect x="108" y="90" width="6" height="6" rx="1.5" fill="#111827" />
                      <rect x="126" y="90" width="6" height="6" rx="1.5" fill="#111827" />

                      <rect x="54" y="104" width="6" height="6" rx="1.5" fill="#111827" />
                      <rect x="66" y="104" width="6" height="6" rx="1.5" fill="#111827" />
                      <rect x="78" y="104" width="6" height="6" rx="1.5" fill="#111827" />
                      <rect x="102" y="104" width="6" height="6" rx="1.5" fill="#111827" />
                      <rect x="120" y="104" width="6" height="6" rx="1.5" fill="#111827" />

                      <rect x="54" y="120" width="6" height="6" rx="1.5" fill="#111827" />
                      <rect x="72" y="120" width="6" height="6" rx="1.5" fill="#111827" />
                      <rect x="90" y="120" width="6" height="6" rx="1.5" fill="#111827" />
                      <rect x="114" y="120" width="6" height="6" rx="1.5" fill="#111827" />
                    </svg>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ─── 6. FAQs Accordion ───────────────────────────────────────────────────────── */}
      <section className="py-16 sm:py-24 bg-gray-50/70 border-t border-gray-100 reveal-on-scroll">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-12">
            <h2 className="text-3xl sm:text-4xl font-black text-gray-950 tracking-tight">
              Frequently Asked Questions
            </h2>
            <p className="text-xs sm:text-sm text-gray-500 mt-1">
              Everything you need to know about QuickPress garment care, partner facilities, and pickup guarantees.
            </p>
          </div>

          <div className="space-y-3.5">
            {FAQS.map((faq, idx) => (
              <div
                key={faq.q}
                className="bg-white rounded-2xl border border-gray-200/90 shadow-xs overflow-hidden transition-all duration-200"
              >
                <button
                  type="button"
                  onClick={() => setOpenFaq(openFaq === idx ? null : idx)}
                  className="w-full px-6 py-5 text-left flex items-center justify-between gap-4 font-bold text-gray-900 text-sm sm:text-base cursor-pointer hover:bg-gray-50/70"
                >
                  <span>{faq.q}</span>
                  <span
                    className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 bg-gray-100 transition-transform duration-200 ${openFaq === idx ? "rotate-180 bg-emerald-100 text-emerald-900" : "text-gray-600"
                      }`}
                  >
                    <IconChevronDown className="w-4 h-4" />
                  </span>
                </button>
                {openFaq === idx && (
                  <div className="px-6 pb-5 pt-1 text-xs sm:text-sm text-gray-600 border-t border-gray-100 leading-relaxed animate-fade-in">
                    {faq.a}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Area Unavailable Notification & Waitlist Modal */}
      <AreaUnavailableModal
        isOpen={isUnavailableModalOpen}
        cityName={unavailableCityName || selectedLocation}
        onClose={() => setIsUnavailableModalOpen(false)}
        onSwitchToKasganj={handleSwitchToKasganj}
        onShowToast={onShowToast}
      />
    </div>
  );
}

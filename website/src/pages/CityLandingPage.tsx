import React, { useState, useEffect, useMemo } from "react";
import { ModalType } from "@/types";
import {
  IconCheck,
  IconMapPin,
  IconArrowRight,
  IconIron,
  IconFootprints,
  IconShield,
  IconBolt,
  IconSparkle,
} from "@/components/Icons";
import { handleGetStartedRedirect } from "@/utils/storeRedirect";
import { apiUrl } from "@/utils/api";
import { dialSupportHelpline, openSupportWhatsApp } from "@/utils/supportContact";

interface CityLandingPageProps {
  onOpenModal: (modal: ModalType) => void;
  serviceFocus?: "laundry" | "dry-cleaning" | "steam-iron" | "shoe-cleaning";
  cityName?: string;
}

// Comprehensive Locality Mappings for Major Indian Cities & Metros
const CITY_LOCALITIES: Record<string, string[]> = {
  delhi: [
    "Connaught Place",
    "South Extension",
    "Hauz Khas",
    "Saket",
    "Dwarka",
    "Rohini",
    "Vasant Kunj",
    "Lajpat Nagar",
    "Karol Bagh",
    "Pitampura",
    "Janakpuri",
    "Mayur Vihar",
  ],
  noida: [
    "Sector 18",
    "Sector 62",
    "Sector 137",
    "Sector 76",
    "Sector 50",
    "Sector 150",
    "Greater Noida West",
    "Noida Expressway",
    "Sector 128",
    "Sector 104",
  ],
  gurgaon: [
    "Cyber City",
    "DLF Phase 1-5",
    "Golf Course Road",
    "Sohna Road",
    "Sector 56",
    "Sushant Lok",
    "MG Road",
    "Sector 48",
    "Golf Course Extension",
  ],
  mumbai: [
    "Bandra West",
    "Andheri West",
    "Juhu",
    "Powai",
    "Colaba",
    "Lower Parel",
    "Dadar",
    "Malad West",
    "Thane West",
    "Navi Mumbai",
    "Borivali",
    "Ghatkopar",
  ],
  bangalore: [
    "Koramangala",
    "Indiranagar",
    "HSR Layout",
    "Whitefield",
    "Electronic City",
    "Marathahalli",
    "Bellandur",
    "JP Nagar",
    "Jayanagar",
    "Sarjapur Road",
  ],
  bengaluru: [
    "Koramangala",
    "Indiranagar",
    "HSR Layout",
    "Whitefield",
    "Electronic City",
    "Marathahalli",
    "Bellandur",
    "JP Nagar",
    "Jayanagar",
    "Sarjapur Road",
  ],
  hyderabad: [
    "Gachibowli",
    "Hitec City",
    "Madhapur",
    "Jubilee Hills",
    "Banjara Hills",
    "Kondapur",
    "Kukatpally",
    "Secunderabad",
    "Begumpet",
    "Manikonda",
  ],
  pune: [
    "Kothrud",
    "Viman Nagar",
    "Baner",
    "Wakad",
    "Hinjawadi",
    "Koregaon Park",
    "Aundh",
    "Hadapsar",
    "Magarpatta",
    "Kalyani Nagar",
  ],
  lucknow: [
    "Gomti Nagar",
    "Hazratganj",
    "Alambagh",
    "Indira Nagar",
    "Mahanagar",
    "Aliganj",
    "Ashiyana",
    "Chowk",
    "Vibhuti Khand",
    "Jankipuram",
  ],
  jaipur: [
    "Malviya Nagar",
    "Vaishali Nagar",
    "C-Scheme",
    "Mansarovar",
    "Raja Park",
    "Tonk Road",
    "Vidhyadhar Nagar",
    "Civil Lines",
    "Jagatpura",
  ],
  chandigarh: [
    "Sector 17",
    "Sector 35",
    "Sector 22",
    "Sector 8",
    "Mohali Phase 7",
    "Panchkula Sector 20",
    "Zirakpur",
    "Sector 43",
  ],
  kolkata: [
    "Salt Lake",
    "New Town",
    "Park Street",
    "Ballygunge",
    "Alipore",
    "Gariahat",
    "Dum Dum",
    "Rajarhat",
    "Behala",
    "Howrah",
  ],
  kasganj: [
    "Soron Gate",
    "Railway Station Road",
    "Bilram Gate",
    "Housing Board Colony",
    "Kaliyanpur",
    "Ashok Nagar",
    "Gandhi Murti",
    "Prabhu Park",
    "Ganjdundwara Road",
    "Mission Compound",
    "Nadarai Gate",
    "Chungi Chauraha",
  ],
  aligarh: [
    "Civil Lines",
    "Center Point",
    "Ramghat Road",
    "Medical College Road",
    "Marris Road",
    "Swarna Jayanti Nagar",
    "GT Road",
    "Quarsi",
  ],
  agra: [
    "Sanjay Place",
    "Fatehabad Road",
    "Kamla Nagar",
    "Dayalbagh",
    "Shahganj",
    "Sikandra",
    "Tajganj",
    "Khandari",
  ],
};

const DEFAULT_LOCALITIES = [
  "City Center",
  "Commercial District",
  "IT & Business Park Zone",
  "Civil Lines",
  "Sector 1 to 25",
  "Main Market Area",
  "Residential Enclaves",
  "Railway Station Corridor",
  "University Campus Area",
  "Expressway & Bypass Road",
];

const LOCAL_SERVICES = [
  {
    id: "wash-fold",
    title: "Doorstep Wash & Fold Laundry",
    price: "From ₹49 / kg",
    turnaround: "24 Hours Standard Turnaround",
    highlight: "Processed by vetted local laundromat partners with separate bag tagging, clean wash, and hygienic sealed packaging.",
    tag: "Most Popular",
  },
  {
    id: "steam-iron",
    title: "Crisp Steam Ironing",
    price: "From ₹9 / piece",
    turnaround: "12 - 24 Hours",
    highlight: "Crisp temperature-controlled steam pressing and hygienic packaging handled by verified local stores.",
    tag: "Daily Essential",
  },
  {
    id: "dry-cleaning",
    title: "Specialty Dry Cleaning",
    price: "From ₹149 / piece",
    turnaround: "48 Hours Standard",
    highlight: "Gentle specialist solvent dry cleaning and care-tag inspection for suits, silk sarees, blazers, and wedding wear.",
    tag: "Fabric Safe",
  },
  {
    id: "shoe-spa",
    title: "Sneaker & Footwear Care Spa",
    price: "From ₹199 / pair",
    turnaround: "48 - 72 Hours",
    highlight: "Hand-detailed foam scrub, sole groove cleaning, suede nap brushing, and hygienic packaging.",
    tag: "Deep Restoration",
  },
  {
    id: "blanket-care",
    title: "Double Blanket, Razai & Quilt Care",
    price: "From ₹199 / piece",
    turnaround: "48 Hours",
    highlight: "Separate heavy-capacity machine washing and hygienic sealed packaging by vetted commercial partners.",
    tag: "Seasonal Care",
  },
  {
    id: "b2b-contract",
    title: "Commercial Institutional Laundry",
    price: "Volume Contract Rates",
    turnaround: "Scheduled Daily Logistics",
    highlight: "Separate batch weigh-in tracking, scheduled pickups, and GST tax invoices (SAC 9997) for hotels, hostels, and enterprises.",
    tag: "Enterprise B2B",
  },
];

function formatCityDisplay(raw: string): string {
  if (!raw) return "All India";
  const cleaned = raw.trim().replace(/-/g, " ");
  return cleaned
    .split(" ")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(" ");
}

export function CityLandingPage({ onOpenModal, serviceFocus = "laundry", cityName = "All India" }: CityLandingPageProps) {
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [liveCityAreas, setLiveCityAreas] = useState<string[] | null>(null);
  const [liveServices, setLiveServices] = useState<
    Array<{ id: string; title: string; price: string; turnaround: string; highlight: string; tag: string }> | null
  >(null);

  const displayCity = formatCityDisplay(cityName);
  const cityKey = (cityName || "").toLowerCase().replace(/[^a-z]/g, "");

  useEffect(() => {
    const controller = new AbortController();

    fetch(apiUrl("/api/public/cities"), { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((rows) => {
        if (!Array.isArray(rows)) return;
        const matched = rows.find((item) => {
          const slug = String(item?.slug || item?.name || item?.city || "")
            .toLowerCase()
            .replace(/[^a-z]/g, "");
          return slug && (slug === cityKey || slug.includes(cityKey) || cityKey.includes(slug));
        });
        if (matched && Array.isArray(matched.areas) && matched.areas.length > 0) {
          setLiveCityAreas(matched.areas.map((a: unknown) => String(a)));
        }
      })
      .catch(() => {});

    fetch(apiUrl("/api/public/services"), { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((rows) => {
        if (!Array.isArray(rows) || rows.length === 0) return;
        const mapped = rows.slice(0, 6).map((item, idx) => ({
          id: String(item?.id || `svc-${idx}`),
          title: String(item?.title || item?.name || "Laundry Care"),
          price: item?.price ? `From ₹${item.price}` : String(item?.priceLabel || "Standard Rates"),
          turnaround: String(item?.turnaround || "24 - 48 Hours"),
          highlight: String(
            item?.description || "Vetted local laundromat processing with OTP handover and digital tax invoice."
          ),
          tag: String(item?.category || "Care Service"),
        }));
        setLiveServices(mapped);
      })
      .catch(() => {});

    return () => controller.abort();
  }, [cityKey]);

  const activeAreas = useMemo(
    () => (liveCityAreas && liveCityAreas.length > 0 ? liveCityAreas : CITY_LOCALITIES[cityKey] || DEFAULT_LOCALITIES),
    [liveCityAreas, cityKey]
  );
  const displayedServices = liveServices && liveServices.length > 0 ? liveServices : LOCAL_SERVICES;

  const isNational = !cityName || cityKey === "allindia" || cityKey === "india";

  const getH1 = () => {
    const locText = isNational ? "in India" : `in ${displayCity}`;
    switch (serviceFocus) {
      case "dry-cleaning":
        return `Best Dry Cleaning Service ${locText} — Free Doorstep Pickup`;
      case "steam-iron":
        return `Best Steam Ironing Service ${locText} — 15-Minute Pickup`;
      case "shoe-cleaning":
        return `Best Sneaker & Shoe Spa ${locText} — Deep Restoration`;
      default:
        return `Best Laundry & Dry Cleaning Service ${locText} — Doorstep Pickup`;
    }
  };

  const getSubtitle = () => {
    const locText = isNational ? "across India" : `across ${displayCity}`;
    switch (serviceFocus) {
      case "dry-cleaning":
        return `Specialty dry cleaning for suits, silk sarees, blazers, and wedding wear with 15-minute express doorstep pickup and 48-hour turnaround ${locText}.`;
      case "steam-iron":
        return `Crisp steam ironing & hygienic packaging by vetted local partners, with 15-minute express pickup and 12 to 24-hour delivery ${locText}.`;
      case "shoe-cleaning":
        return `Professional footwear care, gentle hand scrubbing, suede brushing, and hygienic packaging for sneakers and formal shoes ${locText}.`;
      default:
        return `QuickPress connects households with vetted & verified local laundromat partners for 15-minute express pickup, steam ironing, dry cleaning, and 24-hour turnaround ${locText}.`;
    }
  };

  const faqs = [
    {
      q: `How fast is QuickPress laundry pickup ${isNational ? "in my city" : `in ${displayCity}`}?`,
      a: `Our trained delivery captain arrives at your doorstep within 15 minutes of booking ${isNational ? "across covered cities in India" : `in ${displayCity}`}, or at your selected scheduled time slot.`,
    },
    {
      q: `Do you charge extra for doorstep pickup and delivery ${isNational ? "in India" : `in ${displayCity}`}?`,
      a: "No! QuickPress offers transparent per-kg and per-piece rates with free doorstep collection and delivery across all primary residential and commercial areas.",
    },
    {
      q: `Which localities ${isNational ? "are covered by QuickPress" : `in ${displayCity} do you cover`}?`,
      a: isNational
        ? "We operate across major metros and urban hubs including Delhi NCR, Mumbai, Bangalore, Hyderabad, Pune, Lucknow, Jaipur, Chandigarh, Kasganj, and are rapidly expanding pan-India."
        : `We cover all major neighborhoods across ${displayCity} including ${activeAreas.slice(0, 6).join(", ")}, and surrounding districts.`,
    },
    {
      q: "Are my expensive silk sarees, suits, and designer wear safe?",
      a: "Yes. Orders with silk sarees, suits, and delicate wear are routed to vetted dry cleaning specialists with separate bag tagging, photo verification, and care-tag compliant processing.",
    },
    {
      q: "Does QuickPress provide commercial B2B contracts for hotels and institutions?",
      a: "Yes! QuickPress coordinates bulk commercial laundry through vetted partner facilities with scheduled pickups, dual-scale weigh-ins, and SAC 9997 digital tax invoices.",
    },
  ];

  return (
    <div className="min-h-screen bg-white text-[#0C0C0C] pt-8 sm:pt-12 pb-20 overflow-x-clip">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 pb-4 flex items-center justify-between">
        <a
          href="/"
          className="inline-flex items-center gap-2 text-xs font-semibold text-[#4B5563] hover:text-[#05AC5F] transition-colors"
        >
          <span>← Back to QuickPress</span>
        </a>
        <button
          type="button"
          onClick={() => onOpenModal("booking")}
          className="text-xs font-semibold text-[#048A4C] hover:underline cursor-pointer"
        >
          Schedule Doorstep Pickup
        </button>
      </div>

      {/* Hero Section */}
      <section className="relative bg-gradient-to-b from-[#F4FBF7] via-white to-[#F9FAFC] py-14 md:py-20 border-y border-[#DDE5ED]">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="flex flex-col items-center text-center">
            {/* Main H1 */}
            <h1 className="text-3xl sm:text-4xl md:text-5xl lg:text-6xl font-black tracking-tight text-slate-950 max-w-4xl leading-tight">
              {getH1()}
            </h1>

            {/* Subtitle */}
            <p className="mt-5 text-base sm:text-lg text-slate-600 max-w-2xl font-medium leading-relaxed">
              {getSubtitle()}
            </p>

            {/* Key Trust Highlights */}
            <div className="mt-6 flex flex-wrap items-center justify-center gap-4 text-xs font-semibold text-slate-700">
              <span className="flex items-center gap-1.5 bg-white px-3 py-1.5 rounded-lg border border-slate-200 shadow-2xs">
                <IconCheck className="size-3.5 text-emerald-600" /> 15-Min Express Pickup
              </span>
              <span className="flex items-center gap-1.5 bg-white px-3 py-1.5 rounded-lg border border-slate-200 shadow-2xs">
                <IconCheck className="size-3.5 text-black" /> Vetted Local Partners
              </span>
              <span className="flex items-center gap-1.5 bg-white px-3 py-1.5 rounded-lg border border-slate-200 shadow-2xs font-semibold">
                <IconCheck className="size-3.5 text-black" /> OTP Handover &amp; Tagging
              </span>
              <span className="flex items-center gap-1.5 bg-white px-3 py-1.5 rounded-lg border border-slate-200 shadow-2xs font-semibold">
                <IconCheck className="size-3.5 text-black" /> Rated 4.9/5 Across India
              </span>
            </div>

            {/* CTAs */}
            <div className="mt-8 flex flex-col sm:flex-row items-center gap-3.5 w-full sm:w-auto">
              <button
                type="button"
                onClick={handleGetStartedRedirect}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] px-7 py-3.5 text-sm font-bold text-white shadow-xs active:scale-95 transition-all cursor-pointer"
              >
                <span>Book Doorstep Pickup Now</span>
                <IconArrowRight className="size-4 text-white" />
              </button>
              <button
                type="button"
                onClick={() =>
                  void openSupportWhatsApp(
                    `Hi QuickPress, I want to book a laundry pickup${isNational ? "" : ` in ${displayCity}`}`
                  )
                }
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl border border-[#DDE5ED] hover:border-[#05AC5F] bg-white px-6 py-3.5 text-sm font-bold text-[#0C0C0C] hover:bg-[#F9FAFC] active:scale-95 transition-all cursor-pointer"
              >
                <span>Book via WhatsApp</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Services & Live Pricing Table */}
      <section className="py-16 bg-slate-50 border-b border-slate-200/80">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="text-center max-w-3xl mx-auto mb-12">
            <h2 className="text-2xl sm:text-3xl font-black text-slate-950">
              Service Menu &amp; Delivery Timelines
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              Zero hidden fees. We weigh and inspect garments right at your doorstep before issuing digital receipt.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {displayedServices.map((s) => (
              <div
                key={s.id}
                className="flex flex-col justify-between rounded-2xl border-2 border-zinc-200 hover:border-black bg-white p-6 shadow-xs transition-all duration-300"
              >
                <div>
                  <div className="flex items-center justify-end gap-2">
                    <span className="text-xs font-semibold text-slate-500">{s.turnaround}</span>
                  </div>
                  <h3 className="mt-3 text-lg font-black text-slate-950">{s.title}</h3>
                  <p className="mt-2 text-xs text-slate-600 leading-relaxed">{s.highlight}</p>
                </div>

                <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between">
                  <div className="text-base font-black text-black">{s.price}</div>
                  <button
                    type="button"
                    onClick={handleGetStartedRedirect}
                    className="inline-flex items-center gap-1 text-xs font-black text-black hover:underline cursor-pointer"
                  >
                    <span>Book</span>
                    <IconArrowRight className="size-3.5 text-black" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* How QuickPress Works */}
      <section className="py-16 bg-white border-b border-slate-200/80">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="text-center max-w-3xl mx-auto mb-12">
            <h2 className="text-2xl sm:text-3xl font-black text-slate-950">
              How Doorstep Laundry Works
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            <div className="rounded-2xl border-2 border-zinc-200 hover:border-black bg-white p-6 text-center transition-all duration-300">
              <div className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-zinc-100 text-black border border-zinc-200 font-black text-lg mb-4">
                1
              </div>
              <h3 className="text-base font-black text-slate-950">Schedule Pickup</h3>
              <p className="mt-2 text-xs text-slate-600 leading-relaxed">
                Choose your required care vertical and time slot on withquickpress.com or the Android App.
              </p>
            </div>

            <div className="rounded-2xl border-2 border-zinc-200 hover:border-black bg-white p-6 text-center transition-all duration-300">
              <div className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-zinc-100 text-black border border-zinc-200 font-black text-lg mb-4">
                2
              </div>
              <h3 className="text-base font-black text-slate-950">15-Min Express Pickup &amp; Processing</h3>
              <p className="mt-2 text-xs text-slate-600 leading-relaxed">
                OTP-verified captain collects tagged bags fast. Vetted partners wash, steam iron, and pack items cleanly.
              </p>
            </div>

            <div className="rounded-2xl border-2 border-zinc-200 hover:border-black bg-white p-6 text-center transition-all duration-300">
              <div className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-zinc-100 text-black border border-zinc-200 font-black text-lg mb-4">
                3
              </div>
              <h3 className="text-base font-black text-slate-950">Fresh Doorstep Delivery</h3>
              <p className="mt-2 text-xs text-slate-600 leading-relaxed">
                Clothes delivered neatly packed, crisp, and fresh within 24 to 48 hours right to your door.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Local FAQs Accordion */}
      <section className="py-16 bg-slate-50">
        <div className="mx-auto max-w-4xl px-4 sm:px-6">
          <div className="text-center max-w-2xl mx-auto mb-10">
            <h2 className="text-2xl sm:text-3xl font-black text-slate-950">
              {displayCity} Laundry Service FAQs
            </h2>
          </div>

          <div className="space-y-3">
            {faqs.map((faq, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div
                  key={faq.q}
                  className="rounded-xl border-2 border-zinc-200 hover:border-black bg-white overflow-hidden shadow-2xs transition-all duration-300"
                >
                  <button
                    type="button"
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    className="flex w-full items-center justify-between p-4 sm:p-5 text-left text-sm sm:text-base font-bold text-slate-900 cursor-pointer"
                  >
                    <span>{faq.q}</span>
                    <span className="ml-3 shrink-0 text-black text-lg font-black">
                      {isOpen ? "−" : "+"}
                    </span>
                  </button>
                  {isOpen && (
                    <div className="px-4 pb-4 sm:px-5 sm:pb-5 text-xs sm:text-sm text-slate-600 font-normal leading-relaxed border-t border-slate-100 pt-3">
                      {faq.a}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Bottom CTA Banner */}
          <div className="mt-12 rounded-3xl bg-[#E8F5EE] p-8 text-center text-[#0C0C0C] border border-[#BFE3CE]">
            <h3 className="text-xl sm:text-2xl font-bold text-[#0C0C0C]">
              Ready for Fresh, Clean Clothes {isNational ? "in India" : `in ${displayCity}`}?
            </h3>
            <p className="mt-2 text-xs sm:text-sm text-[#333333] max-w-xl mx-auto">
              Schedule your doorstep pickup in 60 seconds. Our delivery captain will arrive at your home within 15 minutes!
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <button
                type="button"
                onClick={handleGetStartedRedirect}
                className="rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] px-6 py-3 text-xs sm:text-sm font-bold text-white active:scale-95 transition-all cursor-pointer"
              >
                Book Doorstep Pickup
              </button>
              <button
                type="button"
                onClick={() => void dialSupportHelpline()}
                className="rounded-xl border border-[#DDE5ED] hover:border-[#05AC5F] bg-white px-6 py-3 text-xs sm:text-sm font-bold text-[#0C0C0C] active:scale-95 transition-all cursor-pointer"
              >
                Call Support Helpline
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

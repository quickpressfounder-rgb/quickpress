import React, { useState, useEffect } from "react";
import { ArrowLeft, ArrowRight, Phone, MessageCircle, Copy, CheckCircle2, Star } from "lucide-react";
import { ModalType } from "@/types";
import { apiUrl } from "@/utils/api";
import {
  SupportChannels,
  fetchSupportChannels,
  dialSupportHelpline,
  openSupportWhatsApp,
} from "@/utils/supportContact";

interface StorePageProps {
  partnerId: string;
  onOpenModal: (modal: ModalType) => void;
  onShowToast: (msg: string) => void;
  onNavigateHome: () => void;
}

interface StoreServiceView {
  id: string;
  title: string;
  price: string;
  turnaround: string;
  tagline: string;
  details: string[];
}

const DEFAULT_STORE_SERVICES: StoreServiceView[] = [
  {
    id: "wash-fold",
    title: "Wash & Crisp Fold",
    price: "₹49 / kg",
    turnaround: "24 Hours",
    tagline: "Everyday clothes, gym wear, bedsheets & towels",
    details: [
      "Vetted local laundromat processing",
      "Color separation & fabric-safe care",
      "Clean drying & neat folding",
      "Separate bag tagging & sealed packaging",
    ],
  },
  {
    id: "steam-press",
    title: "Steam Press & Hanger Care",
    price: "₹25 / piece",
    turnaround: "24 Hours",
    tagline: "Crisp shirts, trousers, suits & ethnic wear",
    details: [
      "Temperature-controlled steam ironing",
      "Safe finishing without scorch",
      "Collar support & optional hangers",
      "Clean garment wrap packaging",
    ],
  },
  {
    id: "dry-clean",
    title: "Specialty Dry Clean",
    price: "₹149 / piece",
    turnaround: "48 Hours",
    tagline: "Silk sarees, blazers, sherwanis & delicate wear",
    details: [
      "Handled by specialty partner workshops",
      "Stain & collar pre-treatment",
      "Color & fabric tag inspection",
      "Protective cover packaging",
    ],
  },
  {
    id: "shoe-care",
    title: "Sneaker & Shoe Care",
    price: "₹199 / pair",
    turnaround: "48–72 Hours",
    tagline: "Canvas, leather, suede & sports sneakers",
    details: [
      "Gentle manual foam scrub cleaning",
      "Sole edge & lace detailing",
      "Interior deodorizing & wipe",
      "Protective return packaging",
    ],
  },
];

export function StorePage({
  partnerId,
  onOpenModal,
  onShowToast,
  onNavigateHome,
}: StorePageProps) {
  const [copiedLink, setCopiedLink] = useState(false);
  const [isLoadingStore, setIsLoadingStore] = useState(true);
  const [storeInfo, setStoreInfo] = useState<{
    name: string;
    city: string;
    address: string;
    rating: number;
    reviewCount: number;
    isOpen: boolean;
    pickupEta: string;
  }>({
    name: "QuickPress Verified Partner Store",
    city: "Kasganj, Uttar Pradesh",
    address: "Local Partner Fulfillment Hub",
    rating: 4.9,
    reviewCount: 0,
    isOpen: true,
    pickupEta: "15 Mins",
  });
  const [services, setServices] = useState<StoreServiceView[]>(DEFAULT_STORE_SERVICES);
  const [supportChannels, setSupportChannels] = useState<SupportChannels | null>(null);
  const [isDialing, setIsDialing] = useState(false);

  const canonicalStoreUrl = `https://withquickpress.com/store/${encodeURIComponent(partnerId)}`;
  const qrCodeUrl = `https://api.qrserver.com/v1/create-qr-code/?size=240x240&margin=8&data=${encodeURIComponent(canonicalStoreUrl)}`;

  useEffect(() => {
    let active = true;
    fetchSupportChannels().then((channels) => {
      if (active && channels) setSupportChannels(channels);
    });

    const loadPartner = async () => {
      setIsLoadingStore(true);
      try {
        const [detailRes, servicesRes] = await Promise.all([
          fetch(apiUrl(`/api/partners/${encodeURIComponent(partnerId)}`)),
          fetch(apiUrl(`/api/partners/${encodeURIComponent(partnerId)}/services`)),
        ]);

        if (active && detailRes.ok) {
          const d = await detailRes.json();
          setStoreInfo({
            name: d.name || d.shopName || "QuickPress Verified Partner Store",
            city: d.city || d.area || "Kasganj, Uttar Pradesh",
            address: d.address || d.landmark || "Local Partner Fulfillment Hub",
            rating: Number(d.rating || 4.9),
            reviewCount: Number(d.reviewCount || d.reviewsCount || 0),
            isOpen: d.isOpen !== false,
            pickupEta: d.pickupTime || d.pickupMinutes ? `${d.pickupMinutes} Mins` : "15 Mins",
          });
        }

        if (active && servicesRes.ok) {
          const svcList = await servicesRes.json();
          if (Array.isArray(svcList) && svcList.length > 0) {
            const mapped: StoreServiceView[] = svcList.map((s: any, idx: number) => ({
              id: String(s.id || s._id || idx),
              title: s.name || s.title || "Laundry Service",
              price: `₹${s.price || s.basePrice || 49} / ${s.unit || "unit"}`,
              turnaround: s.turnaround || s.deliveryTime || "24 Hours",
              tagline: s.description || s.category || "Verified partner garment care",
              details: Array.isArray(s.highlights) && s.highlights.length > 0
                ? s.highlights.slice(0, 4)
                : [
                    "Separate bag tagging per Order ID",
                    "OTP verified pickup & drop",
                    "Live Captain tracking on map",
                    "Digital GST invoice on delivery",
                  ],
            }));
            setServices(mapped);
          }
        }
      } catch {
        // Keep clean fallback catalog when offline or store preview ID
      } finally {
        if (active) setIsLoadingStore(false);
      }
    };

    loadPartner();
    return () => {
      active = false;
    };
  }, [partnerId]);

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(canonicalStoreUrl);
      setCopiedLink(true);
      onShowToast("Store link copied to clipboard!");
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      onShowToast("Could not copy link");
    }
  };

  const handleDialStoreSupport = async () => {
    setIsDialing(true);
    try {
      const updated = await dialSupportHelpline(supportChannels);
      if (updated) setSupportChannels(updated);
    } finally {
      setIsDialing(false);
    }
  };

  const handleShareWhatsApp = async () => {
    const text = `Book laundry & dry clean from ${storeInfo.name} (${partnerId}) on QuickPress: ${canonicalStoreUrl}`;
    const updated = await openSupportWhatsApp(text, supportChannels);
    if (updated) setSupportChannels(updated);
  };

  return (
    <div className="min-h-screen bg-white pt-8 sm:pt-12 pb-20 font-sans text-[#0C0C0C] overflow-x-clip">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8 text-left">
        {/* Top Navigation */}
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={onNavigateHome}
            className="inline-flex items-center gap-2 text-xs font-semibold text-[#4B5563] hover:text-[#05AC5F] transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to QuickPress</span>
          </button>
          <span className="text-[11px] font-semibold text-[#666666]">
            Store ID: {partnerId}
          </span>
        </div>

        {/* Storefront Summary Header */}
        <div className="rounded-3xl bg-[#F9FAFC] border border-[#DDE5ED] p-6 sm:p-9 space-y-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2.5 text-xs">
                <span
                  className={`px-3 py-1 rounded-full font-bold ${
                    storeInfo.isOpen
                      ? "bg-[#E8F5EE] text-[#048A4C]"
                      : "bg-zinc-200 text-[#333333]"
                  }`}
                >
                  {storeInfo.isOpen ? "Open for Pickups" : "Currently Closed"}
                </span>
                <span className="inline-flex items-center gap-1 font-bold text-[#0C0C0C]">
                  <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                  {storeInfo.rating.toFixed(1)}
                  {storeInfo.reviewCount > 0 ? ` (${storeInfo.reviewCount} reviews)` : ""}
                </span>
              </div>

              <h1 className="text-3xl sm:text-4xl font-bold tracking-[-0.03em] text-[#0C0C0C]">
                {isLoadingStore ? "Loading Store Details..." : storeInfo.name}
              </h1>

              <p className="text-sm text-[#4B5563]">
                {storeInfo.address} • {storeInfo.city}
              </p>
            </div>

            <button
              type="button"
              onClick={() => onOpenModal("booking")}
              className="px-6 py-3.5 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] text-white font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer shrink-0"
            >
              <span>Book Pickup Now</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-5 border-t border-[#DDE5ED]">
            {[
              { label: "Express Pickup", value: storeInfo.pickupEta },
              { label: "Standard Return", value: "24 Hours" },
              { label: "Bag Custody", value: "OTP + Separate Tag" },
              { label: "Billing", value: "Digital GST Invoice" },
            ].map((item) => (
              <div key={item.label} className="rounded-2xl bg-white border border-[#DDE5ED] p-3.5">
                <div className="text-[11px] font-semibold text-[#666666]">{item.label}</div>
                <div className="text-sm font-bold text-[#0C0C0C] mt-0.5">{item.value}</div>
              </div>
            ))}
          </div>
        </div>

        {/* Services + QR Standee Split */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-start">
          <div className="lg:col-span-2 space-y-4">
            <div className="pb-2 border-b border-[#DDE5ED]">
              <h2 className="text-xl font-bold text-[#0C0C0C]">Store Services &amp; Rates</h2>
              <p className="text-xs text-[#666666] mt-0.5">
                Live menu synced with store catalog — includes OTP-verified doorstep pickup and return.
              </p>
            </div>

            <div className="space-y-3.5">
              {services.map((srv) => (
                <div
                  key={srv.id}
                  className="rounded-2xl border border-[#DDE5ED] hover:border-[#05AC5F] bg-white p-5 space-y-3 transition-colors"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="space-y-1">
                      <h3 className="text-base font-bold text-[#0C0C0C]">{srv.title}</h3>
                      <p className="text-xs text-[#4B5563]">{srv.tagline}</p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-base font-bold text-[#048A4C]">{srv.price}</p>
                      <p className="text-[11px] font-medium text-[#666666] mt-0.5">{srv.turnaround}</p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-3 border-t border-[#F4F7F9]">
                    {srv.details.map((dt) => (
                      <div key={dt} className="flex items-center gap-2 text-xs text-[#333333]">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#05AC5F] shrink-0" />
                        <span>{dt}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-5 lg:sticky lg:top-8">
            <div className="rounded-3xl border border-[#DDE5ED] bg-[#F9FAFC] p-6 text-center space-y-4">
              <div>
                <h3 className="text-base font-bold text-[#0C0C0C]">Scan QR to Order</h3>
                <p className="text-xs text-[#666666] mt-1">
                  Open directly on mobile in the QuickPress Customer experience.
                </p>
              </div>

              <div className="mx-auto w-48 h-48 rounded-2xl bg-white p-3 border border-[#DDE5ED] flex items-center justify-center">
                <img
                  src={qrCodeUrl}
                  alt={`QuickPress Store QR - ${partnerId}`}
                  loading="lazy"
                  decoding="async"
                  className="w-full h-full object-contain"
                />
              </div>

              <div className="rounded-xl bg-white border border-[#DDE5ED] p-3 text-left space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#666666]">
                    Store URL
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyLink}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-[#048A4C] hover:underline cursor-pointer"
                  >
                    {copiedLink ? <CheckCircle2 className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedLink ? "Copied" : "Copy"}</span>
                  </button>
                </div>
                <div className="text-[11px] text-[#333333] truncate">{canonicalStoreUrl}</div>
              </div>

              <button
                type="button"
                onClick={handleShareWhatsApp}
                className="w-full py-2.5 px-4 rounded-xl bg-white border border-[#DDE5ED] hover:border-[#05AC5F] text-xs font-bold text-[#0C0C0C] inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <MessageCircle className="w-4 h-4 text-[#05AC5F]" />
                <span>Share via WhatsApp</span>
              </button>

              <button
                type="button"
                onClick={() => onOpenModal("booking")}
                className="w-full py-3 px-4 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] text-white font-bold text-sm transition-colors cursor-pointer"
              >
                Schedule Doorstep Pickup
              </button>
            </div>

            <div className="rounded-2xl border border-[#DDE5ED] bg-white p-5 space-y-3">
              <div className="text-sm font-bold text-[#0C0C0C]">Need help with this store?</div>
              <p className="text-xs text-[#4B5563]">
                Reach our operations desk for pickup status or store questions.
              </p>
              <button
                type="button"
                onClick={handleDialStoreSupport}
                disabled={isDialing}
                className="w-full py-2.5 rounded-xl bg-[#F9FAFC] border border-[#DDE5ED] hover:border-[#05AC5F] text-xs font-bold text-[#0C0C0C] inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Phone className="w-3.5 h-3.5 text-[#05AC5F]" />
                <span>{isDialing ? "Connecting..." : "Call Support Desk"}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

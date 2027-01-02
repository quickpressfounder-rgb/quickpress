import React, { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  MapPin,
  Store,
  Navigation,
  ShieldCheck,
  Clock,
  Check,
  Phone,
  Sparkles,
  Shirt,
  Star,
  ChevronDown,
} from "lucide-react";
import { handleGetStartedRedirect } from "@/utils/storeRedirect";

interface IPhone15OrderTrackingProps {
  onOpenBooking?: () => void;
  onShowToast?: (msg: string) => void;
}

export function IPhone15OrderTracking({
  onOpenBooking,
  onShowToast,
}: IPhone15OrderTrackingProps) {
  const [activeTab, setActiveTab] = useState<"map" | "timeline" | "bag">("map");
  const [isDynamicIslandExpanded, setIsDynamicIslandExpanded] = useState(false);
  const [etaMinutes, setEtaMinutes] = useState(12);

  // Subtle realistic ETA ticker loop (12 -> 11 -> 10 -> 12 mins)
  useEffect(() => {
    const timer = setInterval(() => {
      setEtaMinutes((prev) => (prev <= 9 ? 12 : prev - 1));
    }, 5000);
    return () => clearInterval(timer);
  }, []);

  const handleActionClick = () => {
    if (onShowToast) {
      onShowToast("Opening live tracking in the QuickPress customer app...");
    }
    if (onOpenBooking) {
      onOpenBooking();
    } else {
      handleGetStartedRedirect();
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 24, scale: 0.96 }}
      whileInView={{ opacity: 1, y: 0, scale: 1 }}
      viewport={{ once: true, amount: 0.25 }}
      transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
      className="relative mx-auto flex items-center justify-center select-none w-full"
    >
      {/* ─── IPHONE 15 PRO MAX NATURAL TITANIUM CHASSIS (Normalized Radius & Readable Type Scale) ─── */}
      <div className="relative w-full max-w-[330px] sm:max-w-[392px] rounded-3xl p-2.5 sm:p-3 bg-gradient-to-b from-[#D6D4CE] via-[#B9B7B0] to-[#98968F] shadow-[0_24px_60px_rgba(15,23,42,0.16),inset_0_1px_2px_rgba(255,255,255,0.85)] border border-[#A8A69E]">
        {/* Precision Titanium Side Action & Volume Keys */}
        <div className="hidden sm:block absolute -left-[5px] top-24 w-[4px] h-7 bg-[#9A9891] rounded-lg" />
        <div className="hidden sm:block absolute -left-[5px] top-36 w-[4px] h-14 bg-[#9A9891] rounded-lg" />
        <div className="hidden sm:block absolute -left-[5px] top-54 w-[4px] h-14 bg-[#9A9891] rounded-lg" />
        <div className="hidden sm:block absolute -right-[5px] top-40 w-[4px] h-20 bg-[#9A9891] rounded-lg" />

        {/* Slim Uniform Black Pro Max Bezel Framing Pure Bright Display */}
        <div className="rounded-3xl p-1 sm:p-1.5 bg-[#141416] shadow-inner">
          <div className="relative rounded-2xl bg-white text-[#0C0C0C] overflow-hidden flex flex-col justify-between min-h-[600px] sm:min-h-[700px] font-sans">
            {/* ─── PRO MAX STATUS BAR & INTERACTIVE DYNAMIC ISLAND ─── */}
            <div className="pt-2.5 px-4 sm:px-5 pb-2 bg-white border-b border-[#E5E7EB]">
              <motion.button
                type="button"
                layout
                onClick={() => setIsDynamicIslandExpanded((v) => !v)}
                aria-expanded={isDynamicIslandExpanded}
                aria-label="Toggle live Captain arrival details"
                className={`mx-auto bg-[#0C0C0C] hover:bg-[#1C1C1C] text-white rounded-full flex items-center justify-between px-3.5 py-1.5 border border-[#374151] cursor-pointer transition-colors ${
                  isDynamicIslandExpanded ? "w-full min-h-[48px]" : "w-44 min-h-[36px]"
                }`}
              >
                {isDynamicIslandExpanded ? (
                  <div className="flex items-center justify-between w-full text-xs">
                    <div className="flex items-center gap-2 text-left">
                      <span className="w-6 h-6 rounded-full bg-[#05AC5F]/20 text-[#05AC5F] flex items-center justify-center shrink-0">
                        <Navigation className="w-3.5 h-3.5" />
                      </span>
                      <div>
                        <span className="font-bold text-white block leading-tight">Captain Rahul</span>
                        <span className="text-xs text-zinc-300 block leading-tight">
                          {etaMinutes} mins away • Bilram Road
                        </span>
                      </div>
                    </div>
                    <span className="text-xs font-bold text-[#05AC5F] shrink-0">LIVE</span>
                  </div>
                ) : (
                  <>
                    <span className="flex items-center gap-1.5 text-xs font-bold text-[#05AC5F]">
                      <Navigation className="w-3.5 h-3.5" />
                      <span>{etaMinutes}m · Live</span>
                    </span>
                    <ChevronDown className="w-3.5 h-3.5 text-zinc-300" />
                  </>
                )}
              </motion.button>

              <div className="flex items-center justify-between text-xs font-bold text-[#0C0C0C] mt-1.5 px-1">
                <span>9:41</span>
                <div className="flex items-center gap-1.5 text-xs">
                  <span className="font-extrabold">5G</span>
                  <div className="w-5 h-2.5 rounded-lg border border-[#0C0C0C] p-0.5 flex items-center">
                    <div className="h-full w-full bg-[#05AC5F] rounded-lg" />
                  </div>
                </div>
              </div>
            </div>

            {/* ─── MAIN PRO MAX SCREEN CONTENT ─── */}
            <div className="px-4 py-3.5 flex-1 flex flex-col justify-between gap-3.5 bg-[#F9FAFC]">
              {/* Top App Header */}
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#05AC5F]" />
                  <span className="text-xs font-extrabold tracking-wider uppercase text-[#0C0C0C]">
                    Live Tracking
                  </span>
                </div>
                <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-white text-[#048A4C] border border-[#DDE5ED]">
                  #QP-8492
                </span>
              </div>

              {/* Delivery Status Highlight Card (Proper H2 -> H3 Outline) */}
              <motion.div
                layout
                className="rounded-2xl bg-[#E8F5EE] border border-[#BDE2CE] p-3.5 text-left"
              >
                <div className="flex items-center justify-between text-xs font-bold text-[#048A4C] mb-1">
                  <span>Out For Delivery</span>
                  <span>ETA {etaMinutes} mins</span>
                </div>
                <h3 className="text-base font-bold text-[#0C0C0C]">Captain Rahul is on the way</h3>
                <p className="text-xs text-[#333333] mt-1 leading-snug">
                  8 steam-pressed garments arriving at Civil Lines, Kasganj.
                </p>
              </motion.div>

              {/* Accessible, Spacious Segmented Tabs */}
              <div
                role="tablist"
                aria-label="Live order views"
                className="grid grid-cols-3 gap-2 p-1.5 bg-[#EAEFF5] rounded-xl border border-[#DDE5ED]"
              >
                {[
                  { id: "map", label: "GPS Map" },
                  { id: "timeline", label: "Timeline" },
                  { id: "bag", label: "8 Items" },
                ].map((tab) => {
                  const selected = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      onClick={() => setActiveTab(tab.id as "map" | "timeline" | "bag")}
                      className="relative min-h-[40px] py-2 px-2 rounded-xl bg-transparent border border-transparent text-xs font-semibold transition-colors cursor-pointer"
                    >
                      {selected && (
                        <motion.div
                          layoutId="proMaxTabPill"
                          transition={{ type: "spring", stiffness: 380, damping: 30 }}
                          className="absolute inset-0 bg-white rounded-xl shadow-2xs border border-[#DDE5ED]"
                        />
                      )}
                      <span className={`relative z-10 ${selected ? "text-[#0C0C0C]" : "text-[#4B5563] hover:text-[#0C0C0C]"}`}>
                        {tab.label}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Animated Tab Viewport */}
              <div className="relative min-h-[216px]">
                <AnimatePresence mode="wait">
                  {activeTab === "map" && (
                    <motion.div
                      key="tab-map"
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -8 }}
                      transition={{ duration: 0.22 }}
                      className="h-[216px] rounded-2xl bg-[#EEF7F2] border border-[#CDE7D8] p-3 relative overflow-hidden flex flex-col justify-between"
                    >
                      {/* Animated SVG Route Curve */}
                      <svg className="absolute inset-0 w-full h-full pointer-events-none" viewBox="0 0 320 180" fill="none">
                        <path
                          d="M 38 146 Q 105 124 148 90 T 274 34"
                          stroke="#D1E7DB"
                          strokeWidth="8"
                          strokeLinecap="round"
                        />
                        <motion.path
                          d="M 38 146 Q 105 124 148 90 T 274 34"
                          stroke="#05AC5F"
                          strokeWidth="3.5"
                          strokeLinecap="round"
                          initial={{ pathLength: 0.2 }}
                          animate={{ pathLength: 1 }}
                          transition={{ duration: 2.4, repeat: Infinity, repeatType: "reverse", ease: "easeInOut" }}
                        />
                      </svg>

                      {/* Origin Hub */}
                      <div className="absolute left-3.5 bottom-3.5 flex items-center gap-1.5 z-10">
                        <div className="w-6 h-6 rounded-full bg-white border-2 border-[#05AC5F] flex items-center justify-center shadow-xs">
                          <Store className="w-3 h-3 text-[#048A4C]" />
                        </div>
                        <span className="text-xs font-bold text-[#0C0C0C] bg-white px-2 py-0.5 rounded-lg border border-[#DDE5ED]">
                          Partner Hub
                        </span>
                      </div>

                      {/* Moving Animated Captain Pin */}
                      <motion.div
                        animate={{
                          x: [-12, 14, -12],
                          y: [8, -8, 8],
                        }}
                        transition={{ duration: 4.5, repeat: Infinity, ease: "easeInOut" }}
                        className="absolute left-1/2 top-14 -translate-x-1/2 z-20 flex flex-col items-center"
                      >
                        <div className="w-8 h-8 rounded-full bg-[#05AC5F] text-white border-2 border-white shadow-md flex items-center justify-center">
                          <Navigation className="w-3.5 h-3.5" />
                        </div>
                        <span className="mt-1 text-xs font-bold text-white bg-[#0C0C0C] px-2.5 py-0.5 rounded-full whitespace-nowrap">
                          Rahul · 1.2 km
                        </span>
                      </motion.div>

                      {/* Destination Pin */}
                      <div className="absolute right-3.5 top-3.5 flex items-center gap-1.5 z-10">
                        <span className="text-xs font-bold text-[#0C0C0C] bg-white px-2 py-0.5 rounded-lg border border-[#DDE5ED]">
                          Home
                        </span>
                        <div className="w-6 h-6 rounded-full bg-[#0C0C0C] text-white border-2 border-white flex items-center justify-center shadow-xs">
                          <MapPin className="w-3 h-3" />
                        </div>
                      </div>

                      <div className="mt-auto self-start z-10 bg-white border border-[#DDE5ED] rounded-lg px-2.5 py-1 text-xs font-semibold text-[#0C0C0C]">
                        Bilram Road · Live GPS
                      </div>
                    </motion.div>
                  )}

                  {activeTab === "timeline" && (
                    <motion.div
                      key="tab-timeline"
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -8 }}
                      transition={{ duration: 0.22 }}
                      className="min-h-[216px] rounded-2xl bg-white border border-[#DDE5ED] p-3.5 overflow-y-auto space-y-2.5 text-left"
                    >
                      {[
                        { done: true, title: "10:15 AM · Picked Up & Tagged", sub: "Separate OTP bag tag sealed." },
                        { done: true, title: "11:05 AM · Washed & Steamed", sub: "Quality checked at partner hub." },
                        { done: false, active: true, title: "Now · Out For Delivery", sub: "Captain Rahul is 1.2 km away." },
                        { done: false, title: "Delivery OTP Handover", sub: "Share code 4920 at doorstep." },
                      ].map((row, i) => (
                        <div key={i} className={`flex items-start gap-2.5 ${!row.done && !row.active ? "opacity-65" : ""}`}>
                          <div
                            className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${
                              row.done
                                ? "bg-[#05AC5F] text-white"
                                : row.active
                                ? "bg-[#E8F5EE] text-[#048A4C] border border-[#05AC5F]"
                                : "bg-[#F4F7F9] text-[#666666]"
                            }`}
                          >
                            {row.done ? <Check className="w-3 h-3" /> : <Clock className="w-3 h-3" />}
                          </div>
                          <div>
                            <div className="text-xs font-bold text-[#0C0C0C]">{row.title}</div>
                            <div className="text-xs text-[#666666]">{row.sub}</div>
                          </div>
                        </div>
                      ))}
                    </motion.div>
                  )}

                  {activeTab === "bag" && (
                    <motion.div
                      key="tab-bag"
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -8 }}
                      transition={{ duration: 0.22 }}
                      className="min-h-[216px] rounded-2xl bg-white border border-[#DDE5ED] p-3.5 flex flex-col justify-between text-left"
                    >
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between text-xs font-bold text-[#0C0C0C] pb-2 border-b border-[#DDE5ED]">
                          <span className="flex items-center gap-1.5">
                            <Shirt className="w-4 h-4 text-[#05AC5F]" /> Garment Bag Summary
                          </span>
                          <span className="text-[#048A4C]">Paid</span>
                        </div>
                        <div className="flex justify-between text-xs text-[#333333]">
                          <span>Wash &amp; Steam Iron (2.5 kg)</span>
                          <span className="font-semibold text-[#0C0C0C]">₹248</span>
                        </div>
                        <div className="flex justify-between text-xs text-[#333333]">
                          <span>Formal Blazer Dry Clean (1 pc)</span>
                          <span className="font-semibold text-[#0C0C0C]">₹149</span>
                        </div>
                        <div className="flex justify-between text-xs text-[#048A4C] font-semibold">
                          <span>QuickPress Plus Delivery</span>
                          <span>₹0 FREE</span>
                        </div>
                      </div>
                      <div className="pt-2 border-t border-[#DDE5ED] flex items-center justify-between text-xs font-bold text-[#0C0C0C]">
                        <span>GST Invoice Ready</span>
                        <span className="inline-flex items-center gap-1 text-[#048A4C]">
                          <Sparkles className="w-3.5 h-3.5" /> Verified
                        </span>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {/* Captain Identity Card + Delivery OTP */}
              <div className="bg-white border border-[#DDE5ED] rounded-2xl p-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-full bg-[#E8F5EE] border border-[#CDE7D8] text-[#048A4C] font-bold text-xs flex items-center justify-center shrink-0">
                    RK
                  </div>
                  <div className="min-w-0 text-left">
                    <div className="text-xs font-bold text-[#0C0C0C] truncate flex items-center gap-1">
                      <span>Rahul Kumar</span>
                      <Star className="w-3 h-3 fill-[#05AC5F] text-[#05AC5F]" />
                      <span className="text-xs text-[#048A4C]">4.9</span>
                    </div>
                    <div className="text-xs text-[#666666] flex items-center gap-1">
                      <Phone className="w-3 h-3" /> Captain #04
                    </div>
                  </div>
                </div>

                <div className="text-right shrink-0 bg-[#F4FBF7] px-2.5 py-1.5 rounded-xl border border-[#CDE7D8]">
                  <span className="text-xs font-bold text-[#048A4C] block">
                    OTP
                  </span>
                  <span className="text-xs font-extrabold tracking-widest text-[#0C0C0C]">4 9 2 0</span>
                </div>
              </div>

              {/* Bottom CTA Button */}
              <button
                type="button"
                onClick={handleActionClick}
                className="qp-btn-primary w-full"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>Track in QuickPress App →</span>
              </button>
            </div>

            {/* Pro Max Home Indicator */}
            <div className="pb-2.5 pt-1 flex justify-center bg-[#F9FAFC]">
              <div className="w-36 h-1 bg-[#CBD5E1] rounded-full" />
            </div>
          </div>
        </div>
      </div>
    </motion.div>
  );
}

import React, { useState, useRef } from "react";
import { motion, AnimatePresence, useScroll, useSpring, useTransform } from "framer-motion";
import {
  GraduationCap,
  MapPin,
  Clock,
  ShieldCheck,
  Sparkles,
  Zap,
  ArrowRight,
  ExternalLink,
  CheckCircle2,
  XCircle,
  Navigation,
  Building2,
  Scale,
} from "lucide-react";
import { PageType, ModalType } from "@/types";
import { IconInstagram, IconLinkedIn, IconTwitter } from "@/components/Icons";
import logoLight from "@/assets/quickpress-logo.png";

const OPERATING_PILLARS = [
  {
    number: "01",
    title: "Seamless App Booking",
    desc: "Book wash & fold, steam ironing, or dry cleaning in seconds via the QuickPress Customer app with clear upfront pricing.",
    metric: "Under 60s Order Placement",
    icon: Sparkles,
  },
  {
    number: "02",
    title: "OTP & Tag Verification",
    desc: "Every doorstep pickup uses a verified Pickup OTP and separate garment bag tagging at local partner hubs to prevent mix-ups.",
    metric: "Separate Bag Tagging",
    icon: ShieldCheck,
  },
  {
    number: "03",
    title: "Live GPS Captain Tracking",
    desc: "Follow your assigned Captain in real time from pickup dispatch to doorstep drop — zero manual follow-up calls.",
    metric: "Real-Time GPS Map",
    icon: Navigation,
  },
  {
    number: "04",
    title: "15-Min Express Pickup",
    desc: "Fast Captain dispatch reaches your door within ~15 minutes, paired with realistic 24-hour standard garment turnaround.",
    metric: "15m Pickup • 24h Return",
    icon: Zap,
  },
];

const JOURNEY_ROADMAP = [
  {
    step: "01",
    year: "SVM Roots",
    side: "left" as const,
    badge: "Formative Roots",
    shortLabel: "Kasganj Classroom",
    title: "Suraj Prasad Daga Saraswati Vidya Mandir",
    desc: "Studying at Suraj Prasad Daga Saraswati Vidya Mandir, Kasganj, Himanshu Pal learned discipline and self-reliance (स्वावलंबन) — while noticing the daily weekend struggle families faced managing laundry and urgent ironing.",
    highlights: ["Grassroots Observation", "Swavlamban Values", "Problem Discovery"],
    character: "/images/hero-pro-namaste.jpg",
    characterAlt: "QuickPress Founder greeting spirit in branded green cap and polo",
    icon: GraduationCap,
  },
  {
    step: "02",
    year: "2024",
    side: "right" as const,
    badge: "Operations Launch",
    shortLabel: "Hyper-Local Launch",
    title: "Ground Operations Commenced in Kasganj",
    desc: "Turning conviction into execution, QuickPress launched real doorstep pickup operations in Kasganj, proving that fast 15-minute pickups and clean logistics thrive in growing Indian cities too.",
    highlights: ["Doorstep Fleet Live", "15-Min Pickup Active", "Local Hub Trust"],
    character: "/images/stage-01-pickup.jpg",
    characterAlt: "QuickPress Captain in branded emerald cap and polo with pickup bag",
    icon: Zap,
  },
  {
    step: "03",
    year: "2025",
    side: "left" as const,
    badge: "3-App Platform Engine",
    shortLabel: "Technology Stack",
    title: "Customer, Partner & Captain Ecosystem Built",
    desc: "Engineered our end-to-end marketplace connecting households, vetted neighborhood laundromat partners, and delivery Captains — with OTP bag tagging, double-entry settlements, and GST compliance.",
    highlights: ["3 Dedicated Apps", "OTP Bag Verification", "Automated Settlements"],
    character: "/images/stage-02-otp-seal.jpg",
    characterAlt: "QuickPress partner specialist in branded uniform attaching barcode bag tag",
    icon: ShieldCheck,
  },
  {
    step: "04",
    year: "2026 & Beyond",
    side: "right" as const,
    badge: "Pan-India Vision",
    shortLabel: "Scaling Across India",
    title: "Born in Kasganj, Built for Everyday Bharat",
    desc: "Expanding neighborhood-first garment care under QUICKPRESS TECHNOLOGIES PRIVATE LIMITED — empowering local laundry shop owners and 0%-commission Captain earners across Indian towns and cities.",
    highlights: ["Partner Store Uplift", "0% Captain Cut", "Pan-India Expansion"],
    character: "/images/stage-04-delivery.jpg",
    characterAlt: "QuickPress Captain in branded emerald cap and shirt delivering neatly folded stack",
    icon: Sparkles,
  },
];

export function AboutPage({
  onNavigate,
  onOpenModal,
}: {
  onNavigate: (page: PageType) => void;
  onOpenModal: (type: ModalType) => void;
}) {
  const roadmapRef = useRef<HTMLDivElement>(null);
  const [activeTab, setActiveTab] = useState<"struggle" | "solution">("solution");
  const [activeJourneyIdx, setActiveJourneyIdx] = useState<number>(0);

  const { scrollYProgress: journeyScroll } = useScroll({
    target: roadmapRef,
    offset: ["start 78%", "end 62%"],
  });
  const smoothJourneyProgress = useSpring(journeyScroll, {
    stiffness: 120,
    damping: 24,
    restDelta: 0.001,
  });
  const travelingMarkerTop = useTransform(smoothJourneyProgress, [0, 1], ["4%", "91%"]);

  return (
    <div className="pt-24 sm:pt-28 pb-20 bg-white text-[#0C0C0C] font-sans overflow-hidden">
      {/* ─── 1. Clean Light Editorial Hero ──────────────────────────────────── */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-16">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-7 space-y-6 text-left">
            <span className="text-xs font-bold tracking-[0.2em] uppercase text-[#048A4C] block">
              OUR STORY • FOUNDED IN KASGANJ
            </span>
            <motion.h1
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
              className="text-4xl sm:text-6xl font-bold tracking-[-0.04em] leading-[1.06] text-[#0C0C0C]"
            >
              Born in Kasganj.{" "}
              <span className="text-[#05AC5F]">Built for Everyday India.</span>
            </motion.h1>

            <p className="text-base sm:text-lg text-[#333333] leading-relaxed max-w-2xl">
              The real journey of how a young student from{" "}
              <strong className="text-[#0C0C0C]">Suraj Prasad Daga Saraswati Vidya Mandir, Kasganj</strong>{" "}
              observed the daily chaos of household laundry and urgent ironing — and built India&apos;s organized doorstep garment-care marketplace.
            </p>

            {/* Clean Light Stat Chips */}
            <div className="grid grid-cols-3 gap-3 sm:gap-4 pt-2 max-w-xl">
              {[
                { val: "15 Mins", label: "Express Pickup" },
                { val: "24 Hrs", label: "Standard Return" },
                { val: "Est. 2024", label: "Kasganj Roots" },
              ].map((s) => (
                <div
                  key={s.label}
                  className="rounded-2xl bg-[#F9FAFC] border border-[#DDE5ED] px-4 py-3.5 text-left"
                >
                  <div className="text-lg sm:text-2xl font-bold text-[#0C0C0C]">{s.val}</div>
                  <div className="text-[11px] font-medium text-[#666666] mt-0.5">{s.label}</div>
                </div>
              ))}
            </div>
          </div>

          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.1 }}
            className="lg:col-span-5 flex justify-center lg:justify-end"
          >
            <img
              src="/images/hero-pro-namaste.jpg"
              alt="QuickPress branded representative greeting"
              className="w-full max-w-[360px] sm:max-w-[400px] h-auto object-contain mix-blend-multiply select-none"
            />
          </motion.div>
        </div>
      </section>

      {/* ─── 2. Founder Spotlight Card (Light Surface + Crisp Border) ─────── */}
      <section className="py-14 bg-[#F9FAFC] border-y border-[#DDE5ED]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="rounded-3xl bg-white border border-[#DDE5ED] p-7 sm:p-12 shadow-xs">
            <div className="grid lg:grid-cols-12 gap-10 items-center">
              <div className="lg:col-span-7 space-y-5 text-left">
                <div className="flex flex-wrap items-center gap-3 text-xs font-bold">
                  <span className="px-3 py-1 rounded-full bg-[#E8F5EE] text-[#048A4C] uppercase tracking-wider">
                    Founder &amp; Chief Executive Officer
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-[#666666] font-medium">
                    <MapPin className="w-3.5 h-3.5 text-[#05AC5F]" />
                    Kasganj, Uttar Pradesh
                  </span>
                </div>

                <div>
                  <h2 className="text-3xl sm:text-5xl font-bold tracking-[-0.03em] text-[#0C0C0C]">
                    Himanshu Pal
                  </h2>
                  <p className="text-xs sm:text-sm font-medium text-[#666666] mt-1">
                    Also known across the community as Himanshu Baghel
                  </p>
                </div>

                <blockquote className="text-sm sm:text-base text-[#1C1C1C] border-l-4 border-[#05AC5F] bg-[#F4FBF7] p-4 rounded-r-2xl leading-relaxed">
                  &ldquo;We didn&apos;t design QuickPress from a distant metro boardroom. We built it in Kasganj by listening to families tired of spending weekends washing clothes, students rushing before morning classes, and local launderers wanting reliable digital orders.&rdquo;
                </blockquote>

                <div className="space-y-3 text-sm text-[#333333] leading-relaxed">
                  <p>
                    Educated at <strong>Suraj Prasad Daga Saraswati Vidya Mandir, Kasganj</strong>, Himanshu combined grassroots understanding with full-stack engineering to build QuickPress&apos;s Customer, Partner, and Captain platforms.
                  </p>
                </div>
              </div>

              {/* Clean Portrait & Executive Details Card */}
              <div className="lg:col-span-5">
                <div className="rounded-3xl bg-[#F9FAFC] border border-[#DDE5ED] p-5 flex flex-col items-center text-center">
                  <img
                    src="/images/stage-04-delivery.jpg"
                    alt="QuickPress Branded Service Ethos"
                    className="w-60 h-60 object-contain mix-blend-multiply mb-4"
                  />
                  <div className="w-full pt-4 border-t border-[#DDE5ED] flex items-center justify-between text-left">
                    <div>
                      <h4 className="text-base font-bold text-[#0C0C0C]">Himanshu Pal</h4>
                      <p className="text-xs text-[#666666]">Founder &amp; CEO • QuickPress</p>
                    </div>
                    <img src={logoLight} alt="QuickPress" className="h-7 w-auto object-contain" />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ─── 3. Why QuickPress? Before vs Now Animated Toggle ────────────────── */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-20">
        <div className="text-center max-w-3xl mx-auto space-y-4 mb-12">
          <span className="text-xs font-bold tracking-[0.2em] uppercase text-[#048A4C] block">
            THE PROBLEM WE SOLVE
          </span>
          <h2 className="text-3xl sm:text-5xl font-bold tracking-[-0.04em] text-[#0C0C0C]">
            Giving weekends back to Indian homes
          </h2>
          <p className="text-sm sm:text-base text-[#4B5563]">
            Groceries and food arrive on schedule across India — garment care deserved the exact same clarity and reliability.
          </p>

          <div className="inline-flex items-center gap-1.5 p-1.5 rounded-2xl bg-[#F4F7F9] border border-[#DDE5ED] mt-2">
            <button
              type="button"
              onClick={() => setActiveTab("struggle")}
              className={`px-5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                activeTab === "struggle"
                  ? "bg-white text-[#0C0C0C] shadow-xs border border-[#DDE5ED]"
                  : "text-[#666666] hover:text-[#0C0C0C]"
              }`}
            >
              Traditional Routine (Before)
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("solution")}
              className={`px-5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                activeTab === "solution"
                  ? "bg-[#05AC5F] text-white shadow-xs"
                  : "text-[#666666] hover:text-[#0C0C0C]"
              }`}
            >
              QuickPress Experience (Now)
            </button>
          </div>
        </div>

        <AnimatePresence mode="wait">
          {activeTab === "struggle" ? (
            <motion.div
              key="struggle-grid"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.25 }}
              className="grid grid-cols-1 md:grid-cols-3 gap-6"
            >
              {[
                {
                  title: "Weekend Laundry Hours Lost",
                  desc: "Busy parents and students spend hours washing, drying, and sorting batches every Sunday instead of resting or studying.",
                  note: "30+ hours lost every month",
                },
                {
                  title: "Uncertain Pickup & Delivery",
                  desc: "Chasing unorganized local pickups with unclear turnaround promises before weddings, office days, or college exams.",
                  note: "No live schedule visibility",
                },
                {
                  title: "Garment Mix-Ups & Unclear Rates",
                  desc: "Missing shirts, unsealed bags, and arbitrary per-visit pricing with zero itemized billing or GST invoice clarity.",
                  note: "Zero digital accountability",
                },
              ].map((card) => (
                <div
                  key={card.title}
                  className="rounded-3xl bg-[#FFFDFD] border border-rose-200 p-7 space-y-3 text-left"
                >
                  <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center">
                    <XCircle className="w-5 h-5" />
                  </div>
                  <h3 className="font-accent text-xl font-bold text-[#0C0C0C]">{card.title}</h3>
                  <p className="text-sm text-[#4B5563] leading-relaxed">{card.desc}</p>
                  <p className="text-xs font-semibold text-rose-600 pt-1">{card.note}</p>
                </div>
              ))}
            </motion.div>
          ) : (
            <motion.div
              key="solution-grid"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.25 }}
              className="grid grid-cols-1 md:grid-cols-3 gap-6"
            >
              {[
                {
                  title: "15-Minute Express Pickup",
                  desc: "A uniformed QuickPress Captain reaches your doorstep in ~15 minutes and confirms handover with your personal Pickup OTP.",
                  note: "Tracked live door-to-door",
                },
                {
                  title: "Separate OTP Bag Tagging",
                  desc: "Your clothes stay sealed and tagged per order inside local vetted partner shops, eliminating mix-ups completely.",
                  note: "Zero-mixup order batching",
                },
                {
                  title: "24-Hour Delivery & Clear Invoices",
                  desc: "Freshly washed & steam-pressed clothes arrive back in 24 hours along with transparent digital tax invoices.",
                  note: "Upfront transparent pricing",
                },
              ].map((card) => (
                <div
                  key={card.title}
                  className="rounded-3xl bg-[#F4FBF7] border border-[#BDE2CE] p-7 space-y-3 text-left"
                >
                  <div className="w-10 h-10 rounded-xl bg-white border border-[#CDE7D8] text-[#05AC5F] flex items-center justify-center">
                    <CheckCircle2 className="w-5 h-5" />
                  </div>
                  <h3 className="font-accent text-xl font-bold text-[#0C0C0C]">{card.title}</h3>
                  <p className="text-sm text-[#333333] leading-relaxed">{card.desc}</p>
                  <p className="text-xs font-semibold text-[#048A4C] pt-1">{card.note}</p>
                </div>
              ))}
            </motion.div>
          )}
        </AnimatePresence>
      </section>

      {/* ─── 4. ANIMATED ZIG-ZAG JOURNEY ROADMAP (Interactive Timeline + Characters) ─ */}
      <section
        ref={roadmapRef}
        className="py-20 sm:py-28 bg-[#F4F7F9] border-y border-[#DDE5ED] relative overflow-hidden"
      >
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto mb-10 sm:mb-14">
            <span className="text-xs font-bold tracking-[0.2em] uppercase text-[#048A4C] block mb-2">
              OUR JOURNEY ROADMAP
            </span>
            <h2 className="text-3xl sm:text-5xl font-bold tracking-[-0.04em] text-[#0C0C0C]">
              From school benches to national scale.
            </h2>
            <p className="text-sm sm:text-base text-[#333333] mt-3">
              Every chapter of how QuickPress grew from a local Kasganj insight into a multi-city laundry operating network.
            </p>
          </div>

          {/* Clickable Milestone Filter Pills */}
          <div className="flex flex-wrap items-center justify-center gap-2.5 mb-14">
            {JOURNEY_ROADMAP.map((m, idx) => {
              const isSelected = activeJourneyIdx === idx;
              return (
                <button
                  key={m.year}
                  type="button"
                  onClick={() => {
                    setActiveJourneyIdx(idx);
                    document.getElementById(`about-roadmap-${m.step}`)?.scrollIntoView({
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
                    {m.step}
                  </span>
                  <span>{m.year}</span>
                </button>
              );
            })}
          </div>

          {/* Winding SVG Road + Alternating Milestones Paired With Branded Characters */}
          <div className="relative">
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
                  style={{ pathLength: smoothJourneyProgress }}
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

              <motion.div
                style={{ top: travelingMarkerTop }}
                className="absolute left-1/2 -translate-x-1/2 w-9 h-9 rounded-full bg-[#05AC5F] text-white border-4 border-white shadow-lg flex items-center justify-center"
              >
                <Navigation className="w-3.5 h-3.5" />
              </motion.div>
            </div>

            <div className="lg:hidden absolute left-6 top-6 bottom-6 w-1 bg-[#DDE5ED] rounded-full overflow-hidden">
              <motion.div
                className="w-full bg-[#05AC5F] origin-top h-full"
                style={{ scaleY: smoothJourneyProgress }}
              />
            </div>

            <div className="space-y-12 lg:space-y-16 relative z-10">
              {JOURNEY_ROADMAP.map((node, index) => {
                const Icon = node.icon;
                const isLeft = node.side === "left";
                const isActive = activeJourneyIdx === index;

                const storyCard = (
                  <div
                    onMouseEnter={() => setActiveJourneyIdx(index)}
                    className={`rounded-3xl bg-white border p-6 sm:p-7 shadow-xs transition-all duration-300 hover:-translate-y-1 text-left ${
                      isActive ? "border-[#05AC5F] ring-2 ring-[#05AC5F]/15" : "border-[#DDE5ED] hover:border-[#05AC5F]"
                    }`}
                  >
                    <div className="lg:hidden mb-5 rounded-2xl bg-[#F9FAFC] border border-[#DDE5ED] p-3 flex justify-center">
                      <img
                        src={node.character}
                        alt={node.characterAlt}
                        className="w-40 h-40 object-contain mix-blend-multiply"
                      />
                    </div>

                    <div className="flex items-center justify-between mb-4">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-[#048A4C] bg-[#E8F5EE] px-3 py-1 rounded-full">
                        {node.year} • {node.badge}
                      </span>
                      <div className="w-10 h-10 rounded-2xl bg-[#F4FBF7] border border-[#CDE7D8] text-[#048A4C] flex items-center justify-center">
                        <Icon className="w-5 h-5" />
                      </div>
                    </div>

                    <h3 className="font-accent text-xl sm:text-2xl font-bold text-[#0C0C0C]">{node.title}</h3>
                    <p className="text-sm text-[#4B5563] mt-2 leading-relaxed">{node.desc}</p>

                    <div className="mt-4 pt-4 border-t border-[#F4F7F9] grid grid-cols-3 gap-2">
                      {node.highlights.map((h, hIdx) => (
                        <div
                          key={h}
                          className="rounded-xl bg-[#F9FAFC] border border-[#DDE5ED] px-2.5 py-2 text-center"
                        >
                          <span className="text-[10px] font-extrabold text-[#048A4C] block">0{hIdx + 1}</span>
                          <span className="text-[11px] font-semibold text-[#0C0C0C] leading-tight block mt-0.5">
                            {h}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                );

                const charFrame = (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.92 }}
                    whileInView={{ opacity: 1, scale: 1 }}
                    viewport={{ once: true, amount: 0.3 }}
                    transition={{ duration: 0.5, delay: 0.08 }}
                    onMouseEnter={() => setActiveJourneyIdx(index)}
                    className={`hidden lg:flex rounded-3xl bg-white border p-5 flex-col items-center justify-center transition-all duration-300 group cursor-pointer ${
                      isActive ? "border-[#05AC5F] shadow-md" : "border-[#DDE5ED] hover:border-[#05AC5F]"
                    }`}
                  >
                    <div className="w-full flex items-center justify-between text-[11px] font-bold text-[#048A4C] mb-1">
                      <span className="px-2.5 py-0.5 rounded-full bg-[#E8F5EE]">{node.year}</span>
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
                    id={`about-roadmap-${node.step}`}
                    key={node.step}
                    initial={{ opacity: 0, y: 24 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true, amount: 0.25 }}
                    onViewportEnter={() => setActiveJourneyIdx(index)}
                    transition={{ duration: 0.5, delay: index * 0.06, ease: [0.22, 1, 0.36, 1] }}
                    className="relative flex items-center lg:grid lg:grid-cols-12 lg:gap-8 pl-16 lg:pl-0"
                  >
                    <div
                      className={`lg:hidden absolute left-2 top-6 w-9 h-9 rounded-full font-bold text-xs flex items-center justify-center border-4 border-[#F4F7F9] shadow-xs transition-colors ${
                        isActive ? "bg-[#05AC5F] text-white" : "bg-white text-[#0C0C0C] border-[#05AC5F]"
                      }`}
                    >
                      {node.step}
                    </div>

                    <div className="lg:col-span-5 lg:order-1 w-full">
                      {isLeft ? storyCard : charFrame}
                    </div>

                    <div className="hidden lg:flex lg:col-span-2 lg:order-2 justify-center items-center">
                      <motion.button
                        type="button"
                        onClick={() => setActiveJourneyIdx(index)}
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

                    <div className="lg:col-span-5 lg:order-3 w-full">
                      {isLeft ? charFrame : storyCard}
                    </div>
                  </motion.div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* ─── 5. Operating Pillars Grid ───────────────────────────────────────── */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-20">
        <div className="text-center max-w-2xl mx-auto mb-12">
          <span className="text-xs font-bold tracking-[0.2em] uppercase text-[#048A4C] block mb-2">
            OPERATING ENGINE
          </span>
          <h2 className="text-3xl sm:text-5xl font-bold tracking-[-0.04em] text-[#0C0C0C]">
            How QuickPress keeps quality predictable
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {OPERATING_PILLARS.map((pillar) => {
            const Icon = pillar.icon;
            return (
              <motion.div
                key={pillar.number}
                whileHover={{ y: -4 }}
                className="rounded-3xl bg-[#F9FAFC] hover:bg-white border border-[#DDE5ED] hover:border-[#05AC5F] p-6 flex flex-col justify-between transition-all text-left"
              >
                <div>
                  <div className="flex items-center justify-between mb-5">
                    <span className="text-xs font-bold text-[#048A4C] bg-[#E8F5EE] px-2.5 py-1 rounded-full">
                      {pillar.number}
                    </span>
                    <div className="w-10 h-10 rounded-xl bg-white border border-[#DDE5ED] text-[#048A4C] flex items-center justify-center">
                      <Icon className="w-5 h-5" />
                    </div>
                  </div>
                  <h3 className="font-accent text-xl font-bold text-[#0C0C0C]">{pillar.title}</h3>
                  <p className="text-xs sm:text-sm text-[#4B5563] mt-2 leading-relaxed">{pillar.desc}</p>
                </div>
                <div className="mt-5 pt-3 border-t border-[#DDE5ED] text-xs font-semibold text-[#048A4C]">
                  {pillar.metric}
                </div>
              </motion.div>
            );
          })}
        </div>
      </section>

      {/* ─── 6. Leadership & Corporate Governance Cards ──────────────────────── */}
      <section className="py-16 bg-[#F9FAFC] border-y border-[#DDE5ED]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto mb-12">
            <span className="text-xs font-bold tracking-[0.2em] uppercase text-[#048A4C] block mb-2">
              GOVERNANCE
            </span>
            <h2 className="text-3xl sm:text-4xl font-bold tracking-[-0.03em] text-[#0C0C0C]">
              Leadership &amp; Legal Stewardship
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-7 max-w-5xl mx-auto text-left">
            {/* Founder Card */}
            <div className="rounded-3xl bg-white border border-[#DDE5ED] hover:border-[#05AC5F] p-8 space-y-5 transition-colors">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-[#048A4C] bg-[#E8F5EE] px-3 py-1 rounded-full">
                  Founder &amp; CEO
                </span>
                <span className="text-xs font-semibold text-[#666666] flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-[#05AC5F]" /> Kasganj, UP
                </span>
              </div>

              <div>
                <h3 className="text-2xl font-bold text-[#0C0C0C]">Himanshu Pal</h3>
                <p className="text-xs text-[#666666] font-medium">Himanshu Baghel</p>
              </div>

              <p className="text-sm text-[#333333] leading-relaxed">
                Leads product architecture, full-stack engineering, marketplace unit economics, and hyper-local expansion across India.
              </p>

              <div className="flex flex-wrap items-center gap-2 pt-2">
                <a
                  href="https://www.instagram.com/unfiltered_himanshu_._/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-2 rounded-xl bg-[#F9FAFC] border border-[#DDE5ED] hover:border-[#05AC5F] text-xs font-semibold text-[#0C0C0C] inline-flex items-center gap-1.5"
                >
                  <IconInstagram className="w-3.5 h-3.5 text-[#e1306c]" /> Instagram
                </a>
                <a
                  href="https://www.linkedin.com/in/himanshubaghel999"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-2 rounded-xl bg-[#F9FAFC] border border-[#DDE5ED] hover:border-[#05AC5F] text-xs font-semibold text-[#0C0C0C] inline-flex items-center gap-1.5"
                >
                  <IconLinkedIn className="w-3.5 h-3.5 text-[#0077b5]" /> LinkedIn
                </a>
                <a
                  href="https://x.com/himanshubaghel"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-2 rounded-xl bg-[#F9FAFC] border border-[#DDE5ED] hover:border-[#05AC5F] text-xs font-semibold text-[#0C0C0C] inline-flex items-center gap-1.5"
                >
                  <IconTwitter className="w-3.5 h-3.5 text-[#0C0C0C]" /> X
                </a>
              </div>

              <a
                href="https://www.shrisurajprasaddagasvmickasganj.com/"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-between w-full p-3 rounded-xl bg-[#F9FAFC] border border-[#DDE5ED] hover:border-[#05AC5F] text-xs font-semibold text-[#0C0C0C] transition-colors"
              >
                <span className="inline-flex items-center gap-2">
                  <GraduationCap className="w-4 h-4 text-[#048A4C]" />
                  Suraj Prasad Daga SVM Inter College, Kasganj
                </span>
                <ExternalLink className="w-3.5 h-3.5 text-[#666666]" />
              </a>
            </div>

            {/* Directors Card */}
            <div className="rounded-3xl bg-white border border-[#DDE5ED] hover:border-[#05AC5F] p-8 flex flex-col justify-between space-y-5 transition-colors">
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#048A4C] bg-[#E8F5EE] px-3 py-1 rounded-full">
                    Board of Directors
                  </span>
                  <span className="text-xs font-semibold text-[#666666] flex items-center gap-1">
                    <Building2 className="w-3.5 h-3.5 text-[#05AC5F]" /> MCA Corporate Entity
                  </span>
                </div>

                <div>
                  <h3 className="text-2xl font-bold text-[#0C0C0C]">Dhani Ram &amp; Saroj Kumari</h3>
                  <p className="text-xs text-[#666666] font-medium">
                    Legal Directors • QUICKPRESS TECHNOLOGIES PRIVATE LIMITED
                  </p>
                </div>

                <p className="text-sm text-[#333333] leading-relaxed">
                  Oversee statutory corporate governance, GST &amp; financial compliance, partner onboarding integrity, and legal stewardship.
                </p>

                <div className="flex flex-wrap gap-2 pt-1 text-xs font-semibold text-[#0C0C0C]">
                  <span className="px-3 py-1.5 rounded-xl bg-[#F9FAFC] border border-[#DDE5ED] inline-flex items-center gap-1.5">
                    <Scale className="w-3.5 h-3.5 text-[#048A4C]" /> Option A Compliance
                  </span>
                  <span className="px-3 py-1.5 rounded-xl bg-[#F9FAFC] border border-[#DDE5ED]">
                    CIN: U96010UW2026PTC259787
                  </span>
                </div>
              </div>

              <div className="pt-4 border-t border-[#DDE5ED] text-xs text-[#666666]">
                Registered Office: C/O Dhani Ram, Jail Road Nagla Baini, Kasganj, Etah, Uttar Pradesh - 207123
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ─── 7. Pronto Signature Mint Closing CTA Banner ─────────────────────── */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-16">
        <div
          className="rounded-3xl p-8 sm:p-14 text-center space-y-6 border border-[#BFE3CE]"
          style={{ background: "linear-gradient(135deg, #E8F5EE 0%, #C5E5D2 100%)" }}
        >
          <span className="text-xs font-bold tracking-[0.2em] uppercase text-[#048A4C] block">
            JOIN THE NETWORK
          </span>
          <h2 className="text-3xl sm:text-5xl font-bold tracking-[-0.04em] text-[#0C0C0C] max-w-2xl mx-auto">
            Ready to simplify everyday garment care?
          </h2>
          <p className="text-sm sm:text-base text-[#1C1C1C] max-w-xl mx-auto">
            Experience 15-minute doorstep pickups, OTP-tagged local processing, and transparent 24-hour standard delivery.
          </p>

          <div className="flex flex-wrap items-center justify-center gap-4 pt-2">
            <button
              type="button"
              onClick={() => onOpenModal("booking")}
              className="inline-flex items-center gap-2 px-7 py-3.5 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] text-white font-bold text-sm transition-colors cursor-pointer"
            >
              <span>Book Doorstep Pickup (15 Mins)</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate("b2b-partner")}
              className="px-7 py-3.5 rounded-xl bg-white hover:bg-[#F9FAFC] text-[#0C0C0C] border border-[#DDE5ED] text-sm font-bold transition-colors cursor-pointer"
            >
              Partner With Us (B2B)
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}

import React, { useState, useRef } from "react";
import { motion, AnimatePresence, useScroll, useSpring, useTransform } from "framer-motion";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  XCircle,
  MapPin,
  Navigation,
} from "lucide-react";
import { PageType, ModalType } from "@/types";

const GROUND_PROBLEMS = [
  {
    number: "01",
    audience: "Families & Students",
    title: "Sundays lost to buckets, uncertain turnaround & lost clothes",
    problem:
      "In growing cities like Kasganj, working families and college students spent hours washing on weekends — or handed clothes to unorganized shops with no weight receipt, mixed bags, unpredictable delivery times, and hidden extra charges.",
  },
  {
    number: "02",
    audience: "Local Laundromat Partners",
    title: "Skilled shops trapped in paper parchi registers & irregular walk-ins",
    problem:
      "Neighborhood wash and press shop owners worked 12+ hours daily over heavy irons, yet lacked digital discovery, order queue tracking, GST billing clarity, and dependable repeat demand beyond their immediate street.",
  },
  {
    number: "03",
    audience: "Delivery Youth (Captains)",
    title: "Zero structured local earning & unfair platform cuts",
    problem:
      "Local riders looking for dignified daily work faced fragmented errands or steep commission deductions on traditional delivery platforms instead of transparent per-trip payouts on short city routes.",
  },
];

const PROBLEM_TO_SOLUTION_ROADMAP = [
  {
    step: "01",
    phase: "Street Discovery • Kasganj",
    side: "left" as const,
    headline: "Identified the Daily Doorstep Bottleneck",
    problemText:
      "Busy homes and students needed urgent washing and crisp steam ironing without carrying heavy laundry bags across crowded markets.",
    whoSolved:
      "Founder Himanshu Pal (Suraj Prasad Daga Saraswati Vidya Mandir, Kasganj alumnus) mapped real household pickup habits and local market bottlenecks across Kasganj.",
    solutionShipped:
      "Launched 15-minute doorstep pickup slots with clear upfront per-kg & per-piece pricing right from the customer's phone.",
  },
  {
    step: "02",
    phase: "Zero-Mixup Custody • Ops Design",
    side: "right" as const,
    headline: "Replaced Trust Gaps with OTP & Separate Bag Tagging",
    problemText:
      "Customers hesitated to hand over office shirts and delicate sarees because traditional shops often mixed batches or forgot item counts.",
    whoSolved:
      "QuickPress engineering & early vetted Kasganj laundromat partners tested tag-by-order intake workflows directly inside live neighborhood shops.",
    solutionShipped:
      "Enforced 4-digit Pickup/Delivery OTP handover and dedicated bag tagging per Order ID so household orders never mix inside partner machines.",
  },
  {
    step: "03",
    phase: "3-App Platform • Full-Stack Engineering",
    side: "left" as const,
    headline: "Connected Households, Local Shops & Riders in Real Time",
    problemText:
      "Manual phone calls and paper notebooks caused missed pickups, delayed status updates, and payment confusion between customer, shop, and rider.",
    whoSolved:
      "Himanshu Pal architected a synchronized 3-app stack — Customer App, Partner Store Console, and Captain Rider App — backed by FastAPI and PostgreSQL.",
    solutionShipped:
      "Automated dispatch waves, live GPS Captain tracking, SAC 9997 digital tax invoices, and exact double-entry financial settlements.",
  },
  {
    step: "04",
    phase: "Sustainable Economics • Scaling India",
    side: "right" as const,
    headline: "Partner Uplift + 0% Commission for Delivery Captains",
    problemText:
      "Many platforms scale by squeezing local merchants and riders or relying on unsustainable discounts that break local trust.",
    whoSolved:
      "QUICKPRESS TECHNOLOGIES PRIVATE LIMITED structured transparent Option A marketplace governance and strict unit economics from day one.",
    solutionShipped:
      "Partners keep clear scheduled payouts with automated GST/TDS compliance, and Captains keep 100% of delivery fares & tips (0% rider commission).",
  },
];

type EcosystemTab = "households" | "partners" | "captains";

const BEFORE_AFTER_BY_ROLE: Record<
  EcosystemTab,
  {
    subtitle: string;
    before: { title: string; points: string[] };
    after: { title: string; points: string[] };
    ctaLabel: string;
    ctaAction: "booking" | "partner" | "download_app";
  }
> = {
  households: {
    subtitle: "How QuickPress fixes everyday laundry & dry cleaning for families and hostels.",
    before: {
      title: "Before QuickPress (Old Struggle)",
      points: [
        "Hours wasted scrubbing and drying every Sunday morning",
        "Dropping off bags manually with zero live status or ETA",
        "No item count confirmation and frequent garment mix-ups",
        "Arbitrary pricing with no itemized invoice or claim trail",
      ],
    },
    after: {
      title: "With QuickPress (How We Solved It)",
      points: [
        "15-minute doorstep pickup slot with instant Captain assignment",
        "OTP-verified handover and separate bag tag per Order ID",
        "Vetted local partner care with realistic 24-hour standard return",
        "Live GPS tracking + transparent upfront pricing & digital GST invoice",
      ],
    },
    ctaLabel: "Book Doorstep Pickup",
    ctaAction: "booking",
  },
  partners: {
    subtitle: "How local dhobis & laundry store owners upgrade from paper registers to digital scale.",
    before: {
      title: "Before QuickPress (Shop Bottleneck)",
      points: [
        "Relying only on walk-in street traffic and word of mouth",
        "Writing cloth counts on paper slips that tear or get lost",
        "Chasing pending customer cash payments after delivery",
        "Struggling with GST, TDS records, and tax compliance",
      ],
    },
    after: {
      title: "With QuickPress (Partner Engine)",
      points: [
        "Steady digital orders routed directly from nearby neighborhoods",
        "Dedicated Partner App with step-by-step intake & inspection flow",
        "Automated scheduled bank payouts without payment follow-ups",
        "Built-in Option A GST/TDS reporting and clean settlement statements",
      ],
    },
    ctaLabel: "Apply as Partner Store",
    ctaAction: "partner",
  },
  captains: {
    subtitle: "How neighborhood riders earn cleanly without high platform commissions.",
    before: {
      title: "Before QuickPress (Rider Struggle)",
      points: [
        "Losing 20%–30% of daily trip income to platform cuts",
        "Unpredictable long-distance routes burning extra fuel",
        "Unclear COD handling and delayed bank withdrawals",
        "Zero customer verification leading to failed doorstep handovers",
      ],
    },
    after: {
      title: "With QuickPress (Captain App Fix)",
      points: [
        "0% Captain commission — keep 100% of ride fare plus customer tips",
        "Compact hyperlocal neighborhood zones (< 8 km) saving fuel",
        "Live digital wallet ledger with clean COD float & instant settlements",
        "OTP-secured pickup and delivery confirmation on every doorstep visit",
      ],
    },
    ctaLabel: "Download Captain App",
    ctaAction: "download_app",
  },
};

export function WhoWeArePage({
  onNavigate,
  onOpenModal,
}: {
  onNavigate: (page: PageType) => void;
  onOpenModal: (type: ModalType) => void;
}) {
  const roadmapRef = useRef<HTMLDivElement>(null);
  const [activeRole, setActiveRole] = useState<EcosystemTab>("households");
  const [activeStepIdx, setActiveStepIdx] = useState<number>(0);

  const { scrollYProgress: roadProgress } = useScroll({
    target: roadmapRef,
    offset: ["start 75%", "end 65%"],
  });
  const smoothProgress = useSpring(roadProgress, {
    stiffness: 120,
    damping: 24,
    restDelta: 0.001,
  });
  const markerTop = useTransform(smoothProgress, [0, 1], ["4%", "92%"]);

  const roleData = BEFORE_AFTER_BY_ROLE[activeRole];

  return (
    <div className="pt-8 sm:pt-12 pb-20 bg-white text-[#0C0C0C] font-sans overflow-hidden">
      {/* Subtle inline back navigation */}
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pb-4 flex items-center justify-between">
        <button
          type="button"
          onClick={() => onNavigate("home")}
          className="inline-flex items-center gap-2 text-xs font-semibold text-[#4B5563] hover:text-[#05AC5F] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to QuickPress</span>
        </button>
        <span className="text-[11px] font-semibold text-[#666666]">
          Who We Are
        </span>
      </div>

      {/* ─── 1. Hero: Clear Mission & Ownership ──────────────────────────────── */}
      <section className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-14 text-center">
        <div className="space-y-5">
          <span className="text-xs font-bold tracking-[0.2em] uppercase text-[#048A4C] block">
            WHO WE ARE • KASGANJ TO ALL INDIA
          </span>
          <motion.h1
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
            className="text-4xl sm:text-6xl font-bold tracking-[-0.04em] leading-[1.06] text-[#0C0C0C]"
          >
            What was broken in local laundry —{" "}
            <span className="text-[#05AC5F]">and how we fixed it.</span>
          </motion.h1>
          <p className="text-base sm:text-lg text-[#4B5563] max-w-2xl mx-auto leading-relaxed">
            Built in Kasganj, Uttar Pradesh by founder <strong className="text-[#0C0C0C]">Himanshu Pal</strong>, QuickPress connects Indian households, independent local laundromat shops, and 0%-commission Delivery Captains on one organized operating network.
          </p>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 max-w-3xl mx-auto">
            {[
              { value: "15 Mins", label: "Express Doorstep Pickup" },
              { value: "24 Hrs", label: "Standard Return Window" },
              { value: "OTP + Tag", label: "Zero-Mixup Garment Custody" },
              { value: "0% Cut", label: "Delivery Captain Commission" },
            ].map((stat) => (
              <div
                key={stat.label}
                className="rounded-2xl bg-[#F9FAFC] border border-[#DDE5ED] px-4 py-4 text-center"
              >
                <div className="text-lg sm:text-xl font-bold text-[#0C0C0C]">{stat.value}</div>
                <div className="text-[11px] font-medium text-[#666666] mt-0.5">{stat.label}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ─── 2. The Ground Problems We Observed (Kya Problem Thi?) ──────────── */}
      <section className="py-16 bg-[#F9FAFC] border-y border-[#DDE5ED]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl mb-10 space-y-2 text-left">
            <span className="text-xs font-bold tracking-[0.2em] uppercase text-[#048A4C] block">
              01 • THE REAL PROBLEM
            </span>
            <h2 className="text-3xl sm:text-4xl font-bold tracking-[-0.03em] text-[#0C0C0C]">
              Why everyday garment care felt broken across all three sides
            </h2>
            <p className="text-sm sm:text-base text-[#4B5563]">
              Before writing a single line of code, we documented what families, shop owners, and local riders struggled with every single week.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5 text-left">
            {GROUND_PROBLEMS.map((item) => (
              <div
                key={item.number}
                className="rounded-3xl bg-white border border-[#DDE5ED] p-7 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#048A4C]">{item.number}</span>
                  <span className="text-[11px] font-semibold text-[#666666]">{item.audience}</span>
                </div>
                <h3 className="font-accent text-xl font-bold text-[#0C0C0C] leading-snug">
                  {item.title}
                </h3>
                <p className="text-sm text-[#4B5563] leading-relaxed">{item.problem}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ─── 3. Execution Roadmap: Road Me Kaise Aur Kisne Solve Kiya ────────── */}
      <section ref={roadmapRef} className="py-20 bg-white border-b border-[#DDE5ED] relative overflow-hidden">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto mb-14 space-y-3">
            <span className="text-xs font-bold tracking-[0.2em] uppercase text-[#048A4C] block">
              02 • PROBLEM-SOLVING ROADMAP
            </span>
            <h2 className="text-3xl sm:text-5xl font-bold tracking-[-0.04em] text-[#0C0C0C]">
              How we built the solution step by step
            </h2>
            <p className="text-sm sm:text-base text-[#4B5563]">
              Every stage tracks what went wrong on the ground, who stepped in to engineer the fix, and the exact system running live today.
            </p>
          </div>

          <div className="relative">
            {/* Winding SVG Path on Desktop */}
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
                  strokeWidth="26"
                  strokeLinecap="round"
                />
                <motion.path
                  d="M 110 20 C 30 170, 30 300, 110 380 C 190 460, 190 620, 110 720 C 30 820, 30 980, 110 1080 C 160 1140, 160 1210, 110 1260"
                  stroke="#05AC5F"
                  strokeWidth="12"
                  strokeLinecap="round"
                  style={{ pathLength: smoothProgress }}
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
                style={{ top: markerTop }}
                className="absolute left-1/2 -translate-x-1/2 w-9 h-9 rounded-full bg-[#05AC5F] text-white border-4 border-white shadow-md flex items-center justify-center"
              >
                <Navigation className="w-3.5 h-3.5" />
              </motion.div>
            </div>

            {/* Mobile Vertical Line */}
            <div className="lg:hidden absolute left-6 top-6 bottom-6 w-1 bg-[#DDE5ED] rounded-full overflow-hidden">
              <motion.div
                className="w-full bg-[#05AC5F] origin-top h-full"
                style={{ scaleY: smoothProgress }}
              />
            </div>

            <div className="space-y-12 lg:space-y-16 relative z-10">
              {PROBLEM_TO_SOLUTION_ROADMAP.map((node, index) => {
                const isLeft = node.side === "left";
                const isActive = activeStepIdx === index;

                const detailCard = (
                  <div
                    onMouseEnter={() => setActiveStepIdx(index)}
                    className={`rounded-3xl border p-6 sm:p-7 transition-all duration-300 text-left space-y-4 ${
                      isActive
                        ? "bg-white border-[#05AC5F] ring-2 ring-[#05AC5F]/15 shadow-xs"
                        : "bg-[#F9FAFC] border-[#DDE5ED] hover:border-[#05AC5F]"
                    }`}
                  >
                    <div className="text-xs font-bold uppercase tracking-wider text-[#048A4C]">
                      STAGE {node.step} • {node.phase}
                    </div>
                    <h3 className="font-accent text-xl sm:text-2xl font-bold text-[#0C0C0C]">
                      {node.headline}
                    </h3>

                    <div className="space-y-3 pt-1">
                      <div className="rounded-2xl bg-rose-50/70 border border-rose-200 p-3.5">
                        <div className="text-[11px] font-bold uppercase tracking-wider text-rose-700">
                          What The Problem Was
                        </div>
                        <p className="text-xs sm:text-sm text-[#333333] mt-1 leading-relaxed">
                          {node.problemText}
                        </p>
                      </div>

                      <div className="rounded-2xl bg-white border border-[#DDE5ED] p-3.5">
                        <div className="text-[11px] font-bold uppercase tracking-wider text-[#4B5563]">
                          Who Built &amp; Solved It
                        </div>
                        <p className="text-xs sm:text-sm text-[#333333] mt-1 leading-relaxed">
                          {node.whoSolved}
                        </p>
                      </div>

                      <div className="rounded-2xl bg-[#F4FBF7] border border-[#BDE2CE] p-3.5">
                        <div className="text-[11px] font-bold uppercase tracking-wider text-[#048A4C]">
                          Solution Shipped
                        </div>
                        <p className="text-xs sm:text-sm text-[#0C0C0C] mt-1 leading-relaxed font-medium">
                          {node.solutionShipped}
                        </p>
                      </div>
                    </div>
                  </div>
                );

                const chapterLabel = (
                  <div className="hidden lg:flex flex-col justify-center px-6 text-left">
                    <span className="text-xs font-bold uppercase tracking-[0.2em] text-[#048A4C]">
                      STAGE {node.step}
                    </span>
                    <div className="text-2xl font-bold tracking-tight text-[#0C0C0C] mt-1">
                      {node.phase}
                    </div>
                    <p className="text-sm text-[#666666] mt-1 max-w-xs">{node.headline}</p>
                  </div>
                );

                return (
                  <motion.div
                    key={node.step}
                    initial={{ opacity: 0, y: 20 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true, amount: 0.2 }}
                    onViewportEnter={() => setActiveStepIdx(index)}
                    transition={{ duration: 0.45, delay: index * 0.05, ease: [0.22, 1, 0.36, 1] }}
                    className="relative flex items-center lg:grid lg:grid-cols-12 lg:gap-8 pl-16 lg:pl-0"
                  >
                    <div
                      className={`lg:hidden absolute left-2 top-6 w-9 h-9 rounded-full font-bold text-xs flex items-center justify-center border-4 border-white shadow-xs transition-colors ${
                        isActive ? "bg-[#05AC5F] text-white" : "bg-white text-[#0C0C0C] border-[#05AC5F]"
                      }`}
                    >
                      {node.step}
                    </div>

                    <div className="lg:col-span-5 lg:order-1 w-full">
                      {isLeft ? detailCard : chapterLabel}
                    </div>

                    <div className="hidden lg:flex lg:col-span-2 lg:order-2 justify-center items-center">
                      <button
                        type="button"
                        onClick={() => setActiveStepIdx(index)}
                        className={`w-14 h-14 rounded-full font-extrabold text-sm flex items-center justify-center shadow-sm border-4 transition-colors cursor-pointer ${
                          isActive
                            ? "bg-[#05AC5F] border-white text-white"
                            : "bg-white border-[#05AC5F] text-[#0C0C0C]"
                        }`}
                      >
                        {node.step}
                      </button>
                    </div>

                    <div className="lg:col-span-5 lg:order-3 w-full">
                      {isLeft ? chapterLabel : detailCard}
                    </div>
                  </motion.div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* ─── 4. Interactive Problem vs Solution Explorer By Stakeholder ─────── */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
        <div className="text-center max-w-3xl mx-auto space-y-4 mb-10">
          <span className="text-xs font-bold tracking-[0.2em] uppercase text-[#048A4C] block">
            03 • BEFORE VS SOLVED
          </span>
          <h2 className="text-3xl sm:text-4xl font-bold tracking-[-0.03em] text-[#0C0C0C]">
            How each part of the marketplace works today
          </h2>
          <p className="text-sm sm:text-base text-[#4B5563]">{roleData.subtitle}</p>

          <div className="inline-flex flex-wrap items-center justify-center gap-1.5 p-1.5 rounded-2xl bg-[#F4F7F9] border border-[#DDE5ED]">
            {[
              { id: "households" as const, label: "For Households" },
              { id: "partners" as const, label: "For Partner Shops" },
              { id: "captains" as const, label: "For Delivery Captains" },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveRole(tab.id)}
                className={`px-4 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                  activeRole === tab.id
                    ? "bg-[#05AC5F] text-white"
                    : "text-[#4B5563] hover:text-[#0C0C0C]"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <AnimatePresence mode="wait">
          <motion.div
            key={activeRole}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.22 }}
            className="grid grid-cols-1 md:grid-cols-2 gap-6 text-left"
          >
            {/* Problem Card */}
            <div className="rounded-3xl bg-[#FFFDFD] border border-rose-200 p-7 sm:p-8 space-y-5">
              <div className="flex items-center gap-2.5 text-rose-700">
                <XCircle className="w-5 h-5 shrink-0" />
                <h3 className="text-xl font-bold text-[#0C0C0C]">{roleData.before.title}</h3>
              </div>
              <ul className="space-y-3">
                {roleData.before.points.map((pt) => (
                  <li key={pt} className="flex items-start gap-2.5 text-sm text-[#4B5563] leading-relaxed">
                    <span className="w-1.5 h-1.5 rounded-full bg-rose-500 mt-2 shrink-0" />
                    <span>{pt}</span>
                  </li>
                ))}
              </ul>
            </div>

            {/* Solution Card */}
            <div className="rounded-3xl bg-[#F4FBF7] border border-[#BDE2CE] p-7 sm:p-8 flex flex-col justify-between space-y-6">
              <div className="space-y-5">
                <div className="flex items-center gap-2.5 text-[#048A4C]">
                  <CheckCircle2 className="w-5 h-5 shrink-0" />
                  <h3 className="text-xl font-bold text-[#0C0C0C]">{roleData.after.title}</h3>
                </div>
                <ul className="space-y-3">
                  {roleData.after.points.map((pt) => (
                    <li key={pt} className="flex items-start gap-2.5 text-sm text-[#0C0C0C] leading-relaxed">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#05AC5F] mt-2 shrink-0" />
                      <span>{pt}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div>
                <button
                  type="button"
                  onClick={() => onOpenModal(roleData.ctaAction)}
                  className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] text-white text-xs font-bold transition-colors cursor-pointer"
                >
                  <span>{roleData.ctaLabel}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </motion.div>
        </AnimatePresence>
      </section>

      {/* ─── 5. Founder & Entity Stewardship Card ────────────────────────────── */}
      <section className="py-12 bg-[#F9FAFC] border-y border-[#DDE5ED]">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="rounded-3xl bg-white border border-[#DDE5ED] p-7 sm:p-10 space-y-5 text-left">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs font-bold uppercase tracking-wider text-[#048A4C]">
                BUILT FROM GROUND REALITY • KASGANJ, UP
              </span>
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#666666]">
                <MapPin className="w-3.5 h-3.5 text-[#05AC5F]" /> Kasganj, Uttar Pradesh
              </span>
            </div>

            <blockquote className="text-lg sm:text-2xl font-bold tracking-tight text-[#0C0C0C] leading-snug">
              &ldquo;QuickPress wasn&apos;t copied from a metro pitch deck — it was built by fixing real pickup delays, bag mix-ups, and partner settlement headaches on Kasganj streets.&rdquo;
            </blockquote>

            <div className="pt-4 border-t border-[#DDE5ED] flex flex-wrap items-center justify-between gap-3 text-xs text-[#4B5563]">
              <div>
                Founded &amp; engineered by <strong className="text-[#0C0C0C]">Himanshu Pal</strong> •{" "}
                <strong className="text-[#0C0C0C]">QUICKPRESS TECHNOLOGIES PRIVATE LIMITED</strong>
              </div>
              <div className="tabular-nums font-semibold text-[#0C0C0C]">
                CIN: U96010UW2026PTC259787 • Est. 2024
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ─── 6. Closing Signature Mint CTA ───────────────────────────────────── */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-14">
        <div
          className="rounded-3xl p-8 sm:p-12 text-center space-y-5 border border-[#BFE3CE]"
          style={{ background: "linear-gradient(135deg, #E8F5EE 0%, #C5E5D2 100%)" }}
        >
          <span className="text-xs font-bold tracking-[0.2em] uppercase text-[#048A4C] block">
            EXPERIENCE QUICKPRESS
          </span>
          <h2 className="text-2xl sm:text-4xl font-bold tracking-[-0.03em] text-[#0C0C0C] max-w-2xl mx-auto">
            Ready for 15-minute doorstep pickup &amp; verified garment care?
          </h2>
          <p className="text-sm sm:text-base text-[#1C1C1C] max-w-xl mx-auto">
            Book your first wash, steam iron, or dry clean order — or join our partner network.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => onOpenModal("booking")}
              className="px-6 py-3.5 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] text-white font-bold text-sm inline-flex items-center gap-2 transition-colors cursor-pointer"
            >
              <span>Book Doorstep Pickup</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate("contact")}
              className="px-6 py-3.5 rounded-xl bg-white hover:bg-[#F9FAFC] text-[#0C0C0C] border border-[#DDE5ED] font-bold text-sm transition-colors cursor-pointer"
            >
              Contact Support Desk
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}

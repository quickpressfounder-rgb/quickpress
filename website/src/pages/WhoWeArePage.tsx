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
    title: "Sundays wasted washing clothes, lost shirts & late delivery",
    problem:
      "In towns like Kasganj, families spent hours washing and drying clothes every Sunday. If they gave clothes to a local shop, bags got mixed up, rates were unclear, and nobody knew when clothes would come back.",
  },
  {
    number: "02",
    audience: "Local Laundry Shops",
    title: "Paper notebooks, no new customers & messy payment tracking",
    problem:
      "Hardworking laundry and ironing shop owners worked 12+ hours a day, but kept everything in paper diaries. They only got walk-in customers from nearby streets and often had to wait for pending cash.",
  },
  {
    number: "03",
    audience: "Delivery Riders",
    title: "Heavy app commissions & long rides for little pay",
    problem:
      "Local riders wanted honest daily earnings near home, but most delivery apps cut 20%–30% of their income and sent them on long routes that burned too much petrol.",
  },
];

const PROBLEM_TO_SOLUTION_ROADMAP = [
  {
    step: "01",
    phase: "Step 1 • On the Streets of Kasganj",
    side: "left" as const,
    headline: "Finding why home pickups failed",
    problemText:
      "People did not want to carry heavy laundry bags to the market in traffic or heat, and there was no fixed price list.",
    whoSolved:
      "Himanshu Pal (from Suraj Prasad Daga Saraswati Vidya Mandir, Kasganj) talked directly with local families, hostel students, and market shop owners to understand what was missing.",
    solutionShipped:
      "Started 15-minute doorstep pickup with clear per-kg and per-piece prices shown right before you book.",
  },
  {
    step: "02",
    phase: "Step 2 • Fixing Bag Mix-Ups",
    side: "right" as const,
    headline: "Keeping every family's clothes separate and safe",
    problemText:
      "People were scared to give good office shirts or sarees because local shops sometimes lost clothes or mixed two customers' bags together.",
    whoSolved:
      "Himanshu Pal worked with trusted laundry shops in Kasganj to create a clean check-in and bag-tagging rule inside every shop.",
    solutionShipped:
      "Added a 4-digit OTP at pickup and return, plus a separate name tag on every order bag so clothes never mix.",
  },
  {
    step: "03",
    phase: "Step 3 • Building 3 Simple Apps",
    side: "left" as const,
    headline: "Connecting Customer, Shop & Rider without phone calls",
    problemText:
      "Calling on phone again and again to ask 'where is my rider?' or 'how much is my bill?' wasted everyone's time.",
    whoSolved:
      "Himanshu Pal built three easy-to-use apps from scratch — one for Customers, one for Shop Partners, and one for Delivery Captains.",
    solutionShipped:
      "Customers now watch live rider location on the map, shops manage orders cleanly, and everyone gets a proper bill automatically.",
  },
  {
    step: "04",
    phase: "Step 4 • Fair Pay for Everyone",
    side: "right" as const,
    headline: "Helping local shops grow and giving riders 100% of their fare",
    problemText:
      "Many apps charge big fees to riders and shops, which makes service expensive for customers or unfair for workers.",
    whoSolved:
      "Under QUICKPRESS TECHNOLOGIES PRIVATE LIMITED, the team set up direct bank payouts and fair rules for all three sides.",
    solutionShipped:
      "Local shops get regular orders and clear bank payouts, and Delivery Captains pay 0% commission — they keep every rupee they earn plus tips.",
  },
];

type EcosystemTab = "families" | "shops" | "riders";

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
  families: {
    subtitle: "How QuickPress makes laundry easy for homes and students.",
    before: {
      title: "Before QuickPress",
      points: [
        "Wasting every Sunday washing and ironing clothes",
        "Going to the shop yourself to drop and pick up bags",
        "Clothes getting mixed up or missing with no proof",
        "No proper bill or fixed return time",
      ],
    },
    after: {
      title: "After QuickPress",
      points: [
        "A rider picks up clothes from your door in 15 minutes",
        "Your clothes stay in a separate tagged bag with OTP safety",
        "Clean, steam-ironed clothes return to your home in 24 hours",
        "Live map tracking and a clear digital bill on your phone",
      ],
    },
    ctaLabel: "Book a Pickup",
    ctaAction: "booking",
  },
  shops: {
    subtitle: "How local laundry shops get more orders without paper headaches.",
    before: {
      title: "Before QuickPress",
      points: [
        "Waiting all day for walk-in customers from nearby lanes",
        "Writing cloth details on small paper slips that get lost",
        "Chasing customers for pending cash after delivery",
        "Doing taxes and GST records by hand",
      ],
    },
    after: {
      title: "After QuickPress",
      points: [
        "Regular daily orders straight from nearby homes on your phone",
        "Easy Partner App showing every customer's bag and cloth count",
        "Direct, timely bank payouts with zero payment chasing",
        "Ready-made GST and bill records handled inside the system",
      ],
    },
    ctaLabel: "Join as Partner Shop",
    ctaAction: "partner",
  },
  riders: {
    subtitle: "How local riders earn honestly close to home.",
    before: {
      title: "Before QuickPress",
      points: [
        "Losing 20%–30% of daily earnings to app fees",
        "Driving far across town and spending extra on petrol",
        "Waiting days to move cash or earnings to a bank account",
        "No OTP check at customer doors",
      ],
    },
    after: {
      title: "After QuickPress",
      points: [
        "0% commission — riders keep 100% of ride fare and customer tips",
        "Short nearby trips (under 8 km) that save petrol and time",
        "Clear daily wallet with easy bank withdrawals",
        "Simple OTP check at pickup and delivery for safety",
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
  const [activeRole, setActiveRole] = useState<EcosystemTab>("families");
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

      {/* ─── 1. Hero: Simple Story & Facts ──────────────────────────────────── */}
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
            Started in Kasganj, UP by <strong className="text-[#0C0C0C]">Himanshu Pal</strong>, QuickPress makes laundry easy for homes, helps local laundry shops get more orders, and lets delivery riders keep 100% of their ride pay.
          </p>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 max-w-3xl mx-auto">
            {[
              { value: "15 Mins", label: "Pickup From Your Door" },
              { value: "24 Hrs", label: "Clean Clothes Return" },
              { value: "OTP + Tag", label: "No Cloth Mix-Ups" },
              { value: "0% Fee", label: "For Delivery Riders" },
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

      {/* ─── 2. The Ground Problems We Observed ─────────────────────────────── */}
      <section className="py-16 bg-[#F9FAFC] border-y border-[#DDE5ED]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl mb-10 space-y-2 text-left">
            <span className="text-xs font-bold tracking-[0.2em] uppercase text-[#048A4C] block">
              01 • WHAT WAS THE PROBLEM?
            </span>
            <h2 className="text-3xl sm:text-4xl font-bold tracking-[-0.03em] text-[#0C0C0C]">
              Three everyday problems we saw in our own city
            </h2>
            <p className="text-sm sm:text-base text-[#4B5563]">
              Before writing any code, we looked at the real trouble families, local shop owners, and riders faced every week.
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

      {/* ─── 3. Execution Roadmap: Who Fixed It & How ───────────────────────── */}
      <section ref={roadmapRef} className="py-20 bg-white border-b border-[#DDE5ED] relative overflow-hidden">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto mb-14 space-y-3">
            <span className="text-xs font-bold tracking-[0.2em] uppercase text-[#048A4C] block">
              02 • HOW WE SOLVED IT ON THE ROAD
            </span>
            <h2 className="text-3xl sm:text-5xl font-bold tracking-[-0.04em] text-[#0C0C0C]">
              Step-by-step from problem to working solution
            </h2>
            <p className="text-sm sm:text-base text-[#4B5563]">
              Follow the road below to see each problem, who stepped in to fix it, and how it works today.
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
                      {node.phase}
                    </div>
                    <h3 className="font-accent text-xl sm:text-2xl font-bold text-[#0C0C0C]">
                      {node.headline}
                    </h3>

                    <div className="space-y-3 pt-1">
                      <div className="rounded-2xl bg-rose-50/70 border border-rose-200 p-3.5">
                        <div className="text-[11px] font-bold uppercase tracking-wider text-rose-700">
                          The Problem
                        </div>
                        <p className="text-xs sm:text-sm text-[#333333] mt-1 leading-relaxed">
                          {node.problemText}
                        </p>
                      </div>

                      <div className="rounded-2xl bg-white border border-[#DDE5ED] p-3.5">
                        <div className="text-[11px] font-bold uppercase tracking-wider text-[#4B5563]">
                          Who Solved It
                        </div>
                        <p className="text-xs sm:text-sm text-[#333333] mt-1 leading-relaxed">
                          {node.whoSolved}
                        </p>
                      </div>

                      <div className="rounded-2xl bg-[#F4FBF7] border border-[#BDE2CE] p-3.5">
                        <div className="text-[11px] font-bold uppercase tracking-wider text-[#048A4C]">
                          How We Fixed It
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
                      STEP {node.step}
                    </span>
                    <div className="text-2xl font-bold tracking-tight text-[#0C0C0C] mt-1">
                      {node.headline}
                    </div>
                    <p className="text-sm text-[#666666] mt-1 max-w-xs">{node.phase}</p>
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

      {/* ─── 4. Simple Before vs After Switcher ──────────────────────────────── */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
        <div className="text-center max-w-3xl mx-auto space-y-4 mb-10">
          <span className="text-xs font-bold tracking-[0.2em] uppercase text-[#048A4C] block">
            03 • BEFORE VS AFTER
          </span>
          <h2 className="text-3xl sm:text-4xl font-bold tracking-[-0.03em] text-[#0C0C0C]">
            See what changed for everyone
          </h2>
          <p className="text-sm sm:text-base text-[#4B5563]">{roleData.subtitle}</p>

          <div className="inline-flex flex-wrap items-center justify-center gap-1.5 p-1.5 rounded-2xl bg-[#F4F7F9] border border-[#DDE5ED]">
            {[
              { id: "families" as const, label: "For Families" },
              { id: "shops" as const, label: "For Laundry Shops" },
              { id: "riders" as const, label: "For Riders" },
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

      {/* ─── 5. Founder Quote & Company Info ─────────────────────────────────── */}
      <section className="py-12 bg-[#F9FAFC] border-y border-[#DDE5ED]">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="rounded-3xl bg-white border border-[#DDE5ED] p-7 sm:p-10 space-y-5 text-left">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs font-bold uppercase tracking-wider text-[#048A4C]">
                BUILT IN KASGANJ, UTTAR PRADESH
              </span>
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#666666]">
                <MapPin className="w-3.5 h-3.5 text-[#05AC5F]" /> Kasganj, UP
              </span>
            </div>

            <blockquote className="text-lg sm:text-2xl font-bold tracking-tight text-[#0C0C0C] leading-snug">
              &ldquo;We built QuickPress by listening to real families, shop owners, and riders in Kasganj — and fixing every laundry trouble one step at a time.&rdquo;
            </blockquote>

            <div className="pt-4 border-t border-[#DDE5ED] flex flex-wrap items-center justify-between gap-3 text-xs text-[#4B5563]">
              <div>
                Founder: <strong className="text-[#0C0C0C]">Himanshu Pal</strong> •{" "}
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
            TRY QUICKPRESS TODAY
          </span>
          <h2 className="text-2xl sm:text-4xl font-bold tracking-[-0.03em] text-[#0C0C0C] max-w-2xl mx-auto">
            Ready for fast 15-minute pickup at your door?
          </h2>
          <p className="text-sm sm:text-base text-[#1C1C1C] max-w-xl mx-auto">
            Book wash, steam iron, or dry clean in seconds — or talk directly with our support team.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => onOpenModal("booking")}
              className="px-6 py-3.5 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] text-white font-bold text-sm inline-flex items-center gap-2 transition-colors cursor-pointer"
            >
              <span>Book Pickup Now</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate("contact")}
              className="px-6 py-3.5 rounded-xl bg-white hover:bg-[#F9FAFC] text-[#0C0C0C] border border-[#DDE5ED] font-bold text-sm transition-colors cursor-pointer"
            >
              Contact Support
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}

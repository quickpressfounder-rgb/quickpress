import React, { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  XCircle,
  MapPin,
} from "lucide-react";
import { PageType, ModalType } from "@/types";

type ProblemCategory = "all" | "families" | "shops" | "riders";

interface ProblemSolutionItem {
  number: string;
  category: Exclude<ProblemCategory, "all">;
  groupLabel: string;
  title: string;
  problemSummary: string;
  problemPoints: string[];
  whoSolved: string;
  solutionTitle: string;
  solutionSummary: string;
  solutionPoints: string[];
  resultMetric: string;
}

const PROBLEM_SOLUTION_CASES: ProblemSolutionItem[] = [
  {
    number: "01",
    category: "families",
    groupLabel: "For Families & Students",
    title: "Sundays lost washing clothes, or carrying heavy bags in traffic",
    problemSummary:
      "In towns like Kasganj, working parents and college students spent hours scrubbing and drying clothes every weekend. If they used a local ironing or wash shop, someone had to walk or drive the bags there and back.",
    problemPoints: [
      "Hours of weekend family time wasted on laundry chores",
      "Urgent office shirts or college uniforms not ready on time",
      "No easy doorstep pickup for elderly people or hostel students",
    ],
    whoSolved:
      "Founder Himanshu Pal talked to families across Kasganj neighborhoods and tested morning/evening doorstep slot timings.",
    solutionTitle: "15-minute doorstep pickup & 24-hour clean return",
    solutionSummary:
      "You book in under a minute on the QuickPress app, and a nearby Captain reaches your door in ~15 minutes to collect your laundry. Your washed and crisp steam-ironed clothes return to your door within 24 hours.",
    solutionPoints: [
      "Fast 15-minute express pickup right from your home gate",
      "Reliable 24-hour return so office and college plans stay on track",
      "Book wash & fold, steam iron, or dry clean in one place",
    ],
    resultMetric: "15-Min Pickup • 24h Return",
  },
  {
    number: "02",
    category: "families",
    groupLabel: "Trust & Cloth Safety",
    title: "Fear of losing favorite shirts or mixing clothes with other homes",
    problemSummary:
      "Many families stopped using outside wash shops because clothes sometimes got mixed with another customer's bundle, went missing without a count, or came back damaged with zero proof.",
    problemPoints: [
      "No written cloth count at pickup time",
      "Clothes from different houses washed or folded in mixed piles",
      "Zero handover proof if an item went missing",
    ],
    whoSolved:
      "Himanshu Pal and early vetted Kasganj laundromat partners tested a strict tag-and-OTP handover rule inside live shops.",
    solutionTitle: "OTP check at the door + separate bag tag for every order",
    solutionSummary:
      "At pickup and delivery, both you and the Captain confirm a 4-digit OTP. Every customer's clothes stay inside their own tagged bag with their Order ID — never mixed with anyone else's bundle.",
    solutionPoints: [
      "4-digit OTP verification when picking up and dropping off",
      "Separate tagged laundry bag per customer Order ID",
      "Clear fabric and item notes passed straight to the partner shop",
    ],
    resultMetric: "Zero-Mixup OTP Custody",
  },
  {
    number: "03",
    category: "families",
    groupLabel: "Pricing & Tracking",
    title: "Calling the shop again and again — and getting surprise bills",
    problemSummary:
      "Customers had to phone the shop repeatedly to ask whether clothes were washed or out for return. Rates often changed verbally at delivery with no proper bill or tax receipt.",
    problemPoints: [
      "No live update on whether washing is done or rider is on the way",
      "Verbal rates that felt higher at final payment",
      "No itemized digital bill for household or hostel records",
    ],
    whoSolved:
      "QuickPress engineering replaced guesswork calls with a clean pricing card, live GPS map tracking, and automated digital billing.",
    solutionTitle: "Clear upfront pricing, live map tracking & digital GST invoice",
    solutionSummary:
      "You see the exact per-kg or per-piece price before you confirm the order. Watch your rider live on the map and download a clear GST invoice once your clothes arrive.",
    solutionPoints: [
      "Exact upfront prices before pickup — no hidden surprises",
      "Live GPS tracking on your phone for pickup and return",
      "Clean digital GST invoice saved inside your order history",
    ],
    resultMetric: "Live GPS + Clear Bill",
  },
  {
    number: "04",
    category: "shops",
    groupLabel: "For Local Laundry Shops",
    title: "Skilled local shops stuck with paper notebooks & delayed cash",
    problemSummary:
      "Independent laundry and dry-clean owners worked 12+ hours a day, yet relied only on walk-in customers from nearby lanes. Orders were written on paper slips that tore easily, and owners wasted time chasing pending payments.",
    problemPoints: [
      "Slow mid-week days with empty machines and no online reach",
      "Paper register mistakes leading to wrong bills or lost orders",
      "Spending hours collecting pending cash and managing tax rules",
    ],
    whoSolved:
      "Built directly with neighborhood wash & dry-clean shop owners under QUICKPRESS TECHNOLOGIES PRIVATE LIMITED.",
    solutionTitle: "Partner App with steady online orders & direct bank payouts",
    solutionSummary:
      "Vetted local shops join QuickPress without heavy franchise costs. The Partner App gives them organized daily orders, digital bag labels, and regular scheduled bank transfers.",
    solutionPoints: [
      "Daily digital orders sent from customers within 8 km",
      "Step-by-step Partner App screen for intake, wash & ready status",
      "Scheduled direct bank settlements with GST/TDS compliance handled",
    ],
    resultMetric: "Digital Orders + Bank Payouts",
  },
  {
    number: "05",
    category: "riders",
    groupLabel: "For Delivery Riders",
    title: "Riders losing 20%–30% of daily pay to high app commissions",
    problemSummary:
      "On typical delivery apps, local riders spend money on petrol riding across long routes while losing a big share of every trip fare to platform fees.",
    problemPoints: [
      "High platform cuts shrinking daily take-home income",
      "Long cross-city rides eating up petrol and hours",
      "Slow or confusing payout schedules to bank accounts",
    ],
    whoSolved:
      "QuickPress designed compact local delivery zones and a 0%-commission rider rule from day one.",
    solutionTitle: "0% commission for Captains + short trips near home",
    solutionSummary:
      "QuickPress Delivery Captains keep 100% of their delivery fare plus 100% of customer tips. Rides stay inside local neighborhoods so riders earn cleanly and go home on time.",
    solutionPoints: [
      "0% Captain fee — keep every rupee of your ride fare and tips",
      "Short neighborhood routes (under 8 km) saving fuel every day",
      "Clear wallet ledger with easy bank withdrawals",
    ],
    resultMetric: "0% Captain Commission",
  },
];

const THREE_APP_SYSTEM = [
  {
    step: "01",
    appName: "Customer App",
    role: "For Families & Students",
    summary:
      "Pick wash & fold, steam iron, or dry clean, see upfront rates, track your rider live on the map, and verify handover with your 4-digit OTP.",
    actionLabel: "Book a Pickup",
    actionType: "booking" as const,
  },
  {
    step: "02",
    appName: "Partner App",
    role: "For Local Laundry Shops",
    summary:
      "Accept nearby orders, match bag tags, wash and iron clothes cleanly in separate batches, and receive scheduled payouts directly in your bank.",
    actionLabel: "Join as Partner Shop",
    actionType: "partner" as const,
  },
  {
    step: "03",
    appName: "Captain App",
    role: "For Delivery Riders",
    summary:
      "Pick up tagged laundry bags within ~15 minutes, deliver clean clothes back on time, verify OTPs, and keep 100% of ride fares with 0% commission.",
    actionLabel: "Download Captain App",
    actionType: "download_app" as const,
  },
];

export function WhoWeArePage({
  onNavigate,
  onOpenModal,
}: {
  onNavigate: (page: PageType) => void;
  onOpenModal: (type: ModalType) => void;
}) {
  const [selectedCategory, setSelectedCategory] = useState<ProblemCategory>("all");

  const visibleCases =
    selectedCategory === "all"
      ? PROBLEM_SOLUTION_CASES
      : PROBLEM_SOLUTION_CASES.filter((item) => item.category === selectedCategory);

  return (
    <div className="pt-5 sm:pt-10 pb-16 sm:pb-20 bg-white text-[#0C0C0C] font-sans overflow-x-clip">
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

      {/* ─── 1. Hero: Clear Opening Statement ────────────────────────────────── */}
      <section className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-12 text-center">
        <div className="space-y-5">
          <span className="text-xs font-bold tracking-[0.2em] uppercase text-[#048A4C] block">
            WHO WE ARE • PROBLEM &amp; SOLUTION GUIDE
          </span>
          <motion.h1
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
            className="text-4xl sm:text-6xl font-bold tracking-[-0.04em] leading-[1.06] text-[#0C0C0C]"
          >
            What was broken in local laundry —{" "}
            <span className="text-[#05AC5F]">and how we solved every part.</span>
          </motion.h1>
          <p className="text-base sm:text-lg text-[#4B5563] max-w-2xl mx-auto leading-relaxed">
            Started in Kasganj, Uttar Pradesh by founder <strong className="text-[#0C0C0C]">Himanshu Pal</strong>, QuickPress fixes real laundry problems for Indian families, helps neighborhood wash shops grow digitally, and gives riders fair 0%-commission income.
          </p>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 max-w-3xl mx-auto">
            {[
              { value: "15 Mins", label: "Pickup From Home" },
              { value: "24 Hrs", label: "Clean Clothes Return" },
              { value: "OTP + Tag", label: "No Bag Mix-Ups" },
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

      {/* ─── 2. Full Problem & Solution Deep Breakdown (No Roadmap) ───────────── */}
      <section className="py-14 bg-[#F9FAFC] border-y border-[#DDE5ED]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-5 text-left">
            <div className="max-w-2xl space-y-2">
              <span className="text-xs font-bold tracking-[0.2em] uppercase text-[#048A4C] block">
                FULL PROBLEM &amp; SOLUTION BREAKDOWN
              </span>
              <h2 className="text-3xl sm:text-4xl font-bold tracking-[-0.03em] text-[#0C0C0C]">
                Every real problem on the ground — and our exact fix
              </h2>
              <p className="text-sm sm:text-base text-[#4B5563]">
                Filter by group or scroll down to read all 5 problems and how QuickPress solved each one.
              </p>
            </div>

            <div className="inline-flex flex-wrap gap-1.5 p-1.5 rounded-2xl bg-white border border-[#DDE5ED] self-start md:self-auto">
              {[
                { id: "all" as const, label: "All (5)" },
                { id: "families" as const, label: "Families" },
                { id: "shops" as const, label: "Laundry Shops" },
                { id: "riders" as const, label: "Riders" },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSelectedCategory(tab.id)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                    selectedCategory === tab.id
                      ? "bg-[#05AC5F] text-white"
                      : "text-[#4B5563] hover:text-[#0C0C0C]"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <AnimatePresence mode="popLayout">
            <div className="space-y-6">
              {visibleCases.map((item) => (
                <motion.article
                  key={item.number}
                  layout
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
                  className="rounded-3xl bg-white border border-[#DDE5ED] p-6 sm:p-8 text-left space-y-6"
                >
                  {/* Case Header */}
                  <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#F4F7F9]">
                    <div className="flex items-center gap-3">
                      <span className="text-xs font-bold text-[#048A4C] bg-[#E8F5EE] px-3 py-1 rounded-full">
                        {item.number} • {item.groupLabel}
                      </span>
                    </div>
                    <span className="text-xs font-bold text-[#0C0C0C] bg-[#F9FAFC] border border-[#DDE5ED] px-3 py-1 rounded-full">
                      {item.resultMetric}
                    </span>
                  </div>

                  <h3 className="font-accent text-2xl sm:text-3xl font-bold tracking-tight text-[#0C0C0C]">
                    {item.title}
                  </h3>

                  {/* 2-Column Comparison: Problem vs Solution */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                    {/* Left: The Problem */}
                    <div className="rounded-2xl bg-[#FFFDFD] border border-rose-200 p-5 sm:p-6 space-y-4">
                      <div className="flex items-center gap-2 text-rose-700">
                        <XCircle className="w-4 h-4 shrink-0" />
                        <span className="text-xs font-bold uppercase tracking-wider">
                          What The Problem Was
                        </span>
                      </div>
                      <p className="text-sm text-[#333333] leading-relaxed">
                        {item.problemSummary}
                      </p>
                      <ul className="space-y-2 pt-1">
                        {item.problemPoints.map((pt) => (
                          <li key={pt} className="flex items-start gap-2 text-xs sm:text-sm text-[#4B5563]">
                            <span className="w-1.5 h-1.5 rounded-full bg-rose-500 mt-2 shrink-0" />
                            <span>{pt}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    {/* Right: How We Solved It */}
                    <div className="rounded-2xl bg-[#F4FBF7] border border-[#BDE2CE] p-5 sm:p-6 space-y-4">
                      <div className="flex items-center gap-2 text-[#048A4C]">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span className="text-xs font-bold uppercase tracking-wider">
                          QuickPress Solution: {item.solutionTitle}
                        </span>
                      </div>
                      <p className="text-sm text-[#0C0C0C] leading-relaxed">
                        {item.solutionSummary}
                      </p>
                      <ul className="space-y-2 pt-1">
                        {item.solutionPoints.map((pt) => (
                          <li key={pt} className="flex items-start gap-2 text-xs sm:text-sm text-[#0C0C0C] font-medium">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#05AC5F] mt-2 shrink-0" />
                            <span>{pt}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>

                  {/* Who Fixed It Bar */}
                  <div className="rounded-2xl bg-[#F9FAFC] border border-[#DDE5ED] px-4 py-3 text-xs sm:text-sm text-[#333333]">
                    <strong className="text-[#0C0C0C]">Who fixed it:</strong> {item.whoSolved}
                  </div>
                </motion.article>
              ))}
            </div>
          </AnimatePresence>
        </div>
      </section>

      {/* ─── 3. How Our 3 Apps Keep Everything Running Smoothly ─────────────── */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
        <div className="max-w-2xl mb-10 space-y-2 text-left">
          <span className="text-xs font-bold tracking-[0.2em] uppercase text-[#048A4C] block">
            ONE CONNECTED SYSTEM
          </span>
          <h2 className="text-3xl sm:text-4xl font-bold tracking-[-0.03em] text-[#0C0C0C]">
            Three simple apps working together for every order
          </h2>
          <p className="text-sm sm:text-base text-[#4B5563]">
            Instead of phone calls and paper slips, every step stays synced across customer, partner shop, and delivery rider.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5 text-left">
          {THREE_APP_SYSTEM.map((app) => (
            <div
              key={app.step}
              className="rounded-3xl bg-[#F9FAFC] border border-[#DDE5ED] hover:border-[#05AC5F] p-7 flex flex-col justify-between space-y-6 transition-colors"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#048A4C]">{app.step}</span>
                  <span className="text-[11px] font-semibold text-[#666666]">{app.role}</span>
                </div>
                <h3 className="font-accent text-2xl font-bold text-[#0C0C0C]">{app.appName}</h3>
                <p className="text-sm text-[#4B5563] leading-relaxed">{app.summary}</p>
              </div>

              <button
                type="button"
                onClick={() => onOpenModal(app.actionType)}
                className="inline-flex items-center gap-2 text-xs font-bold text-[#048A4C] hover:text-[#0C0C0C] transition-colors cursor-pointer self-start"
              >
                <span>{app.actionLabel}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* ─── 4. Founder Note & Company Fact Strip ────────────────────────────── */}
      <section className="py-12 bg-[#F9FAFC] border-y border-[#DDE5ED]">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="rounded-3xl bg-white border border-[#DDE5ED] p-7 sm:p-10 space-y-5 text-left">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs font-bold uppercase tracking-wider text-[#048A4C]">
                STARTED IN KASGANJ, UTTAR PRADESH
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

      {/* ─── 5. Closing Signature Mint CTA ───────────────────────────────────── */}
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

import React from "react";
import { PageType, ModalType } from "@/types";
import {
  IconInstagram,
  IconFacebook,
  IconLinkedIn,
  IconTwitter,
  IconYouTube,
  IconApple,
  IconGooglePlay,
} from "./Icons";
import { handleGetStartedRedirect } from "@/utils/storeRedirect";
import { APK_CUSTOMER_DOWNLOAD_URL } from "@/utils/mobileAppRedirect";

export function Footer({
  onNavigate,
  onOpenModal,
}: {
  onNavigate: (page: PageType) => void;
  onOpenModal: (type: ModalType) => void;
}) {
  return (
    <footer className="bg-[#080C16] text-white font-sans border-t border-white/10 pt-16 pb-12 select-none">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Top Wordmark Row */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-10 border-b border-white/10 mb-12">
          <div>
            <button
              type="button"
              onClick={() => onNavigate("home")}
              className="text-3xl sm:text-4xl font-black tracking-tight inline-flex items-center cursor-pointer hover:opacity-90 transition-opacity"
            >
              <span className="text-white">Quick</span>
              <span className="text-[#05AC5F]">Press</span>
            </button>
            <p className="text-xs sm:text-sm text-slate-400 mt-1.5 max-w-md">
              India&apos;s hyper-local laundry marketplace connecting households with vetted local laundromat partners &amp; verified captains.
            </p>
          </div>
          <div className="flex flex-wrap gap-3 text-xs">
            <a
              href="mailto:official.quickpress@gmail.com"
              className="px-3.5 py-2 rounded-full bg-white/5 border border-white/10 text-emerald-400 hover:bg-white/10 transition-colors font-medium"
            >
              official.quickpress@gmail.com
            </a>
            <a
              href="tel:+919258730561"
              className="px-3.5 py-2 rounded-full bg-white/5 border border-white/10 text-slate-200 hover:bg-white/10 transition-colors font-medium"
            >
              +91 9258730561
            </a>
          </div>
        </div>

        {/* 5-Column Directory (Pronto + Zomato Editorial Alignment) */}
        <div className="grid grid-cols-2 md:grid-cols-5 gap-8 mb-12 text-left">
          <div>
            <h5 className="text-xs font-bold tracking-widest uppercase text-slate-200 mb-4">
              Company
            </h5>
            <ul className="space-y-2.5 text-xs sm:text-sm text-slate-400">
              {[
                { label: "Who We Are", page: "who-we-are" as PageType },
                { label: "Founder Story", page: "about" as PageType },
                { label: "Blog & Stories", page: "blog" as PageType },
                { label: "Work With Us", page: "careers" as PageType },
                { label: "Investor Relations", page: "investor-relations" as PageType },
                { label: "Contact Support", page: "contact" as PageType },
              ].map((item) => (
                <li key={item.page}>
                  <button
                    type="button"
                    onClick={() => onNavigate(item.page)}
                    className="hover:text-[#05AC5F] transition-colors cursor-pointer text-left"
                  >
                    {item.label}
                  </button>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h5 className="text-xs font-bold tracking-widest uppercase text-slate-200 mb-4">
              Services
            </h5>
            <ul className="space-y-2.5 text-xs sm:text-sm text-slate-400">
              {[
                "Wash & Fold",
                "Wash & Steam Iron",
                "Dry Cleaning",
                "Steam Press",
                "Shoe Spa & Care",
                "Blankets & Quilts",
              ].map((svc) => (
                <li key={svc}>
                  <button
                    type="button"
                    onClick={() => onOpenModal("booking")}
                    className="hover:text-[#05AC5F] transition-colors cursor-pointer text-left"
                  >
                    {svc}
                  </button>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h5 className="text-xs font-bold tracking-widest uppercase text-slate-200 mb-4">
              For Partners
            </h5>
            <ul className="space-y-2.5 text-xs sm:text-sm text-slate-400">
              <li>
                <button
                  type="button"
                  onClick={() => onOpenModal("partner")}
                  className="hover:text-[#05AC5F] transition-colors cursor-pointer text-left"
                >
                  Register Laundromat
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate("b2b-partner")}
                  className="hover:text-[#05AC5F] transition-colors cursor-pointer text-left"
                >
                  B2B Hotel &amp; Hostel Supply
                </button>
              </li>
              <li>
                <a
                  href="/apks/QuickPress-Partner.apk"
                  download
                  className="hover:text-[#05AC5F] transition-colors inline-block"
                >
                  Partner App (Android APK)
                </a>
              </li>
              <li>
                <a
                  href="/apks/QuickPress-Captain.apk"
                  download
                  className="hover:text-[#05AC5F] transition-colors inline-block"
                >
                  Captain App (Android APK)
                </a>
              </li>
            </ul>
          </div>

          <div>
            <h5 className="text-xs font-bold tracking-widest uppercase text-slate-200 mb-4">
              Trust &amp; Legal
            </h5>
            <ul className="space-y-2.5 text-xs sm:text-sm text-slate-400">
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate("privacy")}
                  className="hover:text-[#05AC5F] transition-colors cursor-pointer text-left"
                >
                  Privacy Policy
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate("terms")}
                  className="hover:text-[#05AC5F] transition-colors cursor-pointer text-left"
                >
                  Terms &amp; Garment Policy
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate("report-fraud")}
                  className="text-rose-400 hover:text-rose-300 transition-colors cursor-pointer text-left font-medium"
                >
                  Report Fraud
                </button>
              </li>
              <li>
                <a
                  href="mailto:official.quickpress@gmail.com?subject=Grievance%20Support"
                  className="hover:text-[#05AC5F] transition-colors inline-block"
                >
                  Grievance Desk
                </a>
              </li>
            </ul>
          </div>

          <div>
            <h5 className="text-xs font-bold tracking-widest uppercase text-slate-200 mb-4">
              Download App
            </h5>
            <div className="space-y-2.5 mb-5 max-w-[175px]">
              <button
                type="button"
                onClick={() => handleGetStartedRedirect()}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 transition-all cursor-pointer text-left"
              >
                <IconApple className="w-5 h-5 text-white shrink-0" />
                <div className="leading-tight">
                  <span className="text-[9px] uppercase tracking-wider text-slate-400 block">
                    Download on
                  </span>
                  <span className="text-xs font-bold text-white block">App Store</span>
                </div>
              </button>

              <a
                href={APK_CUSTOMER_DOWNLOAD_URL}
                download
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 transition-all text-left"
              >
                <IconGooglePlay className="w-5 h-5 text-[#05AC5F] shrink-0" />
                <div className="leading-tight">
                  <span className="text-[9px] uppercase tracking-wider text-slate-400 block">
                    Android Direct
                  </span>
                  <span className="text-xs font-bold text-white block">Customer APK</span>
                </div>
              </a>
            </div>

            <div className="flex items-center gap-2.5">
              {[
                { name: "LinkedIn", href: "https://linkedin.com/company/quickpress", icon: <IconLinkedIn className="w-3.5 h-3.5 text-[#080C16]" /> },
                { name: "Instagram", href: "https://www.instagram.com/with.quickpress", icon: <IconInstagram className="w-3.5 h-3.5 text-[#080C16]" /> },
                { name: "YouTube", href: "https://youtube.com/@quickpress", icon: <IconYouTube className="w-3.5 h-3.5 text-[#080C16]" /> },
                { name: "Facebook", href: "https://www.facebook.com/with.quickpress", icon: <IconFacebook className="w-3.5 h-3.5 text-[#080C16]" /> },
                { name: "X", href: "https://x.com/quickpress", icon: <IconTwitter className="w-3.5 h-3.5 text-[#080C16]" /> },
              ].map((s) => (
                <a
                  key={s.name}
                  href={s.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={s.name}
                  className="w-7 h-7 rounded-full bg-white flex items-center justify-center hover:scale-110 hover:bg-[#05AC5F] transition-all"
                >
                  {s.icon}
                </a>
              ))}
            </div>
          </div>
        </div>

        {/* Statutory Corporate Footer Disclosures */}
        <div className="pt-8 border-t border-white/10 text-left space-y-2 text-[11px] text-slate-400 leading-relaxed">
          <p>
            By continuing past this page, you agree to our Terms of Service, Cookie Policy, Privacy Policy, and Marketplace Garment Care Policies. All processing is executed by independent vetted laundromat partners.
          </p>
          <p className="text-slate-300">
            2026 © <strong className="text-white font-semibold">QUICKPRESS TECHNOLOGIES PRIVATE LIMITED</strong> • CIN:{" "}
            <span className="font-mono text-emerald-300">U96010UW2026PTC259787</span> • GSTIN:{" "}
            <span className="font-mono text-emerald-300">09AABCQ3390H1ZA</span>
          </p>
          <p>
            Registered Office: C/O Dhani Ram, Jail Road Nagla Baini, Kasganj, Etah, Uttar Pradesh - 207123 • Support &amp; Grievance Desk:{" "}
            <a href="mailto:official.quickpress@gmail.com" className="text-white underline hover:text-[#05AC5F]">
              official.quickpress@gmail.com
            </a>{" "}
            |{" "}
            <a href="tel:+919258730561" className="text-white underline hover:text-[#05AC5F]">
              +91 9258730561
            </a>
          </p>
        </div>
      </div>
    </footer>
  );
}

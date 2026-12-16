import React from "react";
import { PageType, ModalType } from "@/types";
import {
  IconInstagram,
  IconLinkedIn,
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
    <footer className="bg-[#F4F7F9] text-[#0C0C0C] font-sans border-t border-[#DDE5ED] pt-16 pb-12 select-none">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Top 5-Column Pronto Layout on Light Surface */}
        <div className="grid grid-cols-2 md:grid-cols-5 gap-8 pb-12 border-b border-[#DDE5ED] text-left">
          <div className="col-span-2 md:col-span-1 space-y-3">
            <button
              type="button"
              onClick={() => onNavigate("home")}
              className="text-2xl font-bold tracking-tight inline-flex items-center cursor-pointer"
            >
              <span className="text-[#0C0C0C]">Quick</span>
              <span className="text-[#05AC5F]">Press</span>
            </button>
            <p className="text-xs text-[#666666] leading-relaxed">
              On-demand doorstep laundry &amp; dry cleaning marketplace in India.
            </p>
            <div className="space-y-1 text-xs pt-1">
              <a href="mailto:official.quickpress@gmail.com" className="text-[#048A4C] font-semibold block hover:underline">
                official.quickpress@gmail.com
              </a>
              <a href="tel:+919258730561" className="text-[#0C0C0C] font-medium block hover:text-[#048A4C]">
                +91 9258730561
              </a>
            </div>
          </div>

          <div>
            <h5 className="text-xs font-bold tracking-wider uppercase text-[#0C0C0C] mb-4">
              SUPPORT
            </h5>
            <ul className="space-y-2.5 text-xs sm:text-sm text-[#333333]">
              <li>
                <button type="button" onClick={() => onNavigate("contact")} className="hover:text-[#048A4C] cursor-pointer text-left">
                  Help &amp; Contact
                </button>
              </li>
              <li>
                <button type="button" onClick={() => onOpenModal("booking")} className="hover:text-[#048A4C] cursor-pointer text-left">
                  Book Doorstep Pickup
                </button>
              </li>
              <li>
                <button type="button" onClick={() => onNavigate("report-fraud")} className="text-red-700 hover:underline cursor-pointer text-left font-medium">
                  Report Fraud
                </button>
              </li>
              <li>
                <a href="mailto:official.quickpress@gmail.com?subject=Grievance" className="hover:text-[#048A4C]">
                  Grievance Desk
                </a>
              </li>
            </ul>
          </div>

          <div>
            <h5 className="text-xs font-bold tracking-wider uppercase text-[#0C0C0C] mb-4">
              COMPANY
            </h5>
            <ul className="space-y-2.5 text-xs sm:text-sm text-[#333333]">
              <li>
                <button type="button" onClick={() => onNavigate("who-we-are")} className="hover:text-[#048A4C] cursor-pointer text-left">
                  Who We Are
                </button>
              </li>
              <li>
                <button type="button" onClick={() => onNavigate("about")} className="hover:text-[#048A4C] cursor-pointer text-left">
                  Founder Story
                </button>
              </li>
              <li>
                <button type="button" onClick={() => onNavigate("careers")} className="hover:text-[#048A4C] cursor-pointer text-left">
                  Careers
                </button>
              </li>
              <li>
                <button type="button" onClick={() => onNavigate("blog")} className="hover:text-[#048A4C] cursor-pointer text-left">
                  Blog &amp; Stories
                </button>
              </li>
              <li>
                <button type="button" onClick={() => onNavigate("investor-relations")} className="hover:text-[#048A4C] cursor-pointer text-left">
                  Investor Relations
                </button>
              </li>
            </ul>
          </div>

          <div>
            <h5 className="text-xs font-bold tracking-wider uppercase text-[#0C0C0C] mb-4">
              LEGAL
            </h5>
            <ul className="space-y-2.5 text-xs sm:text-sm text-[#333333]">
              <li>
                <button type="button" onClick={() => onNavigate("privacy")} className="hover:text-[#048A4C] cursor-pointer text-left">
                  Privacy Policy
                </button>
              </li>
              <li>
                <button type="button" onClick={() => onNavigate("terms")} className="hover:text-[#048A4C] cursor-pointer text-left">
                  Terms &amp; Garment Policy
                </button>
              </li>
              <li>
                <button type="button" onClick={() => onNavigate("b2b-partner")} className="hover:text-[#048A4C] cursor-pointer text-left">
                  B2B Partner Terms
                </button>
              </li>
              <li>
                <button type="button" onClick={() => onOpenModal("partner")} className="hover:text-[#048A4C] cursor-pointer text-left">
                  Partner Onboarding
                </button>
              </li>
            </ul>
          </div>

          <div>
            <h5 className="text-xs font-bold tracking-wider uppercase text-[#0C0C0C] mb-4">
              APPS &amp; SOCIAL
            </h5>
            <div className="space-y-2 max-w-[165px] mb-4">
              <a
                href={APK_CUSTOMER_DOWNLOAD_URL}
                download
                className="w-full flex items-center gap-2 px-3 py-2 rounded-xl bg-white border border-[#DDE5ED] hover:border-[#05AC5F] transition-colors text-left"
              >
                <IconGooglePlay className="w-4 h-4 text-[#05AC5F] shrink-0" />
                <span className="text-xs font-bold text-[#0C0C0C]">Android APK</span>
              </a>
              <button
                type="button"
                onClick={() => handleGetStartedRedirect()}
                className="w-full flex items-center gap-2 px-3 py-2 rounded-xl bg-white border border-[#DDE5ED] hover:border-[#05AC5F] transition-colors text-left cursor-pointer"
              >
                <IconApple className="w-4 h-4 text-[#0C0C0C] shrink-0" />
                <span className="text-xs font-bold text-[#0C0C0C]">App Store</span>
              </button>
            </div>
            <div className="flex items-center gap-2">
              {[
                { name: "Instagram", href: "https://www.instagram.com/with.quickpress", icon: <IconInstagram className="w-3.5 h-3.5 text-[#0C0C0C]" /> },
                { name: "LinkedIn", href: "https://linkedin.com/company/quickpress", icon: <IconLinkedIn className="w-3.5 h-3.5 text-[#0C0C0C]" /> },
                { name: "YouTube", href: "https://youtube.com/@quickpress", icon: <IconYouTube className="w-3.5 h-3.5 text-[#0C0C0C]" /> },
              ].map((s) => (
                <a
                  key={s.name}
                  href={s.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={s.name}
                  className="w-8 h-8 rounded-full bg-white border border-[#DDE5ED] flex items-center justify-center hover:border-[#05AC5F] transition-colors"
                >
                  {s.icon}
                </a>
              ))}
            </div>
          </div>
        </div>

        {/* Pronto SEO Directory Row: ALL SERVICES + LIVE ZONES */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8 py-8 border-b border-[#DDE5ED] text-left">
          <div>
            <h6 className="text-[11px] font-bold tracking-widest uppercase text-[#666666] mb-3">
              ALL SERVICES
            </h6>
            <div className="grid grid-cols-2 gap-y-2 gap-x-4 text-xs text-[#333333]">
              {[
                "Wash & Fold",
                "Wash & Steam Iron",
                "Specialty Dry Clean",
                "Crisp Steam Press",
                "Shoe Spa & Care",
                "Blankets & Quilts",
                "Curtains & Drapes",
                "15-Min Express Pickup",
              ].map((s) => (
                <button key={s} type="button" onClick={() => onOpenModal("booking")} className="text-left hover:text-[#048A4C] cursor-pointer">
                  {s}
                </button>
              ))}
            </div>
          </div>

          <div>
            <h6 className="text-[11px] font-bold tracking-widest uppercase text-[#666666] mb-3">
              ACTIVE ZONES &amp; APPS
            </h6>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-y-2 gap-x-4 text-xs text-[#333333]">
              <span>Soron Gate, Kasganj</span>
              <span>Civil Lines, Kasganj</span>
              <span>Nadrai Gate, Kasganj</span>
              <span>Awas Vikas Colony</span>
              <a href="/apks/QuickPress-Partner.apk" download className="text-[#048A4C] font-medium hover:underline">
                Partner APK
              </a>
              <a href="/apks/QuickPress-Captain.apk" download className="text-[#048A4C] font-medium hover:underline">
                Captain APK
              </a>
            </div>
          </div>
        </div>

        {/* Statutory Corporate Disclosures */}
        <div className="pt-8 text-left space-y-1.5 text-[11px] text-[#666666] leading-relaxed">
          <p className="text-[#0C0C0C]">
            QuickPress © 2026 • <strong className="font-bold">QUICKPRESS TECHNOLOGIES PRIVATE LIMITED</strong> • CIN:{" "}
            <span className="font-mono font-semibold">U96010UW2026PTC259787</span> • GSTIN:{" "}
            <span className="font-mono font-semibold">09AABCQ3390H1ZA</span>
          </p>
          <p>
            Registered Office: C/O Dhani Ram, Jail Road Nagla Baini, Kasganj, Etah, Uttar Pradesh - 207123 • All laundry &amp; dry clean processing is fulfilled by independent vetted local partners.
          </p>
        </div>
      </div>
    </footer>
  );
}

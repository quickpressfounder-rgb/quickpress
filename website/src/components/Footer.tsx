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
    <footer className="bg-[#F4F5F7] text-[#1C1C1C] font-sans border-t border-[#E5E7EB] pt-16 pb-12 select-none">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Top Clean Black Brand Wordmark */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-8 border-b border-[#E5E7EB] mb-10">
          <div>
            <button
              type="button"
              onClick={() => onNavigate("home")}
              className="text-3xl font-bold tracking-tight inline-flex items-center cursor-pointer text-[#1C1C1C]"
            >
              <span>Quick</span>
              <span className="text-[#05AC5F]">Press</span>
            </button>
            <p className="text-xs sm:text-sm text-[#4B5563] mt-1">
              On-demand hyper-local laundry &amp; dry cleaning marketplace.
            </p>
          </div>
          <div className="flex flex-wrap gap-3 text-xs font-medium text-[#1C1C1C]">
            <a href="mailto:official.quickpress@gmail.com" className="hover:text-[#05AC5F] transition-colors">
              official.quickpress@gmail.com
            </a>
            <span className="text-[#9CA3AF]">•</span>
            <a href="tel:+919258730561" className="hover:text-[#05AC5F] transition-colors">
              +91 9258730561
            </a>
          </div>
        </div>

        {/* Clean 5-Column Directory */}
        <div className="grid grid-cols-2 md:grid-cols-5 gap-8 mb-12 text-left">
          <div>
            <h5 className="text-xs font-bold tracking-wider uppercase text-[#1C1C1C] mb-4">
              Company
            </h5>
            <ul className="space-y-2.5 text-xs sm:text-sm text-[#4B5563]">
              {[
                { label: "Who We Are", page: "who-we-are" as PageType },
                { label: "Founder Story", page: "about" as PageType },
                { label: "Blog & Stories", page: "blog" as PageType },
                { label: "Work With Us", page: "careers" as PageType },
                { label: "Investor Relations", page: "investor-relations" as PageType },
                { label: "Contact Us", page: "contact" as PageType },
              ].map((item) => (
                <li key={item.page}>
                  <button
                    type="button"
                    onClick={() => onNavigate(item.page)}
                    className="hover:text-[#1C1C1C] transition-colors cursor-pointer text-left"
                  >
                    {item.label}
                  </button>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h5 className="text-xs font-bold tracking-wider uppercase text-[#1C1C1C] mb-4">
              Services
            </h5>
            <ul className="space-y-2.5 text-xs sm:text-sm text-[#4B5563]">
              {[
                "Wash & Fold",
                "Wash & Steam Iron",
                "Dry Cleaning",
                "Steam Press",
                "Shoe Care",
                "Blankets & Curtains",
              ].map((svc) => (
                <li key={svc}>
                  <button
                    type="button"
                    onClick={() => onOpenModal("booking")}
                    className="hover:text-[#1C1C1C] transition-colors cursor-pointer text-left"
                  >
                    {svc}
                  </button>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h5 className="text-xs font-bold tracking-wider uppercase text-[#1C1C1C] mb-4">
              For Partners
            </h5>
            <ul className="space-y-2.5 text-xs sm:text-sm text-[#4B5563]">
              <li>
                <button
                  type="button"
                  onClick={() => onOpenModal("partner")}
                  className="hover:text-[#1C1C1C] transition-colors cursor-pointer text-left"
                >
                  Partner With Us
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate("b2b-partner")}
                  className="hover:text-[#1C1C1C] transition-colors cursor-pointer text-left"
                >
                  B2B Enterprise Laundry
                </button>
              </li>
              <li>
                <a href="/apks/QuickPress-Partner.apk" download className="hover:text-[#1C1C1C] transition-colors inline-block">
                  Partner App (Android APK)
                </a>
              </li>
              <li>
                <a href="/apks/QuickPress-Captain.apk" download className="hover:text-[#1C1C1C] transition-colors inline-block">
                  Captain App (Android APK)
                </a>
              </li>
            </ul>
          </div>

          <div>
            <h5 className="text-xs font-bold tracking-wider uppercase text-[#1C1C1C] mb-4">
              Learn More
            </h5>
            <ul className="space-y-2.5 text-xs sm:text-sm text-[#4B5563]">
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate("privacy")}
                  className="hover:text-[#1C1C1C] transition-colors cursor-pointer text-left"
                >
                  Privacy Policy
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate("terms")}
                  className="hover:text-[#1C1C1C] transition-colors cursor-pointer text-left"
                >
                  Terms &amp; Conditions
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate("report-fraud")}
                  className="text-red-700 hover:underline cursor-pointer text-left font-medium"
                >
                  Report Fraud
                </button>
              </li>
              <li>
                <a
                  href="mailto:official.quickpress@gmail.com?subject=Grievance%20Support"
                  className="hover:text-[#1C1C1C] transition-colors inline-block"
                >
                  Grievance Support
                </a>
              </li>
            </ul>
          </div>

          <div>
            <h5 className="text-xs font-bold tracking-wider uppercase text-[#1C1C1C] mb-4">
              Social Links
            </h5>
            <div className="flex items-center gap-2 mb-5">
              {[
                { name: "LinkedIn", href: "https://linkedin.com/company/quickpress", icon: <IconLinkedIn className="w-3.5 h-3.5 text-[#1C1C1C]" /> },
                { name: "Instagram", href: "https://www.instagram.com/with.quickpress", icon: <IconInstagram className="w-3.5 h-3.5 text-[#1C1C1C]" /> },
                { name: "YouTube", href: "https://youtube.com/@quickpress", icon: <IconYouTube className="w-3.5 h-3.5 text-[#1C1C1C]" /> },
                { name: "Facebook", href: "https://www.facebook.com/with.quickpress", icon: <IconFacebook className="w-3.5 h-3.5 text-[#1C1C1C]" /> },
                { name: "X", href: "https://x.com/quickpress", icon: <IconTwitter className="w-3.5 h-3.5 text-[#1C1C1C]" /> },
              ].map((s) => (
                <a
                  key={s.name}
                  href={s.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={s.name}
                  className="w-8 h-8 rounded-full bg-white border border-[#D1D5DB] flex items-center justify-center hover:border-[#1C1C1C] transition-colors"
                >
                  {s.icon}
                </a>
              ))}
            </div>

            <div className="space-y-2 max-w-[170px]">
              <button
                type="button"
                onClick={() => handleGetStartedRedirect()}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg bg-white border border-[#D1D5DB] hover:border-[#1C1C1C] transition-colors cursor-pointer text-left text-[#1C1C1C]"
              >
                <IconApple className="w-5 h-5 shrink-0 text-[#1C1C1C]" />
                <div className="leading-tight">
                  <span className="text-[9px] uppercase tracking-wider text-[#6B7280] block">Download on the</span>
                  <span className="text-xs font-bold block">App Store</span>
                </div>
              </button>

              <a
                href={APK_CUSTOMER_DOWNLOAD_URL}
                download
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg bg-white border border-[#D1D5DB] hover:border-[#1C1C1C] transition-colors text-left text-[#1C1C1C]"
              >
                <IconGooglePlay className="w-5 h-5 shrink-0 text-[#05AC5F]" />
                <div className="leading-tight">
                  <span className="text-[9px] uppercase tracking-wider text-[#6B7280] block">GET IT ON</span>
                  <span className="text-xs font-bold block">Android APK</span>
                </div>
              </a>
            </div>
          </div>
        </div>

        {/* Statutory Corporate Footer Disclosures (Light Grey Surface + Black Text) */}
        <div className="pt-8 border-t border-[#E5E7EB] text-left space-y-2 text-[11px] text-[#4B5563] leading-relaxed">
          <p>
            By continuing past this page, you agree to our Terms of Service, Cookie Policy, Privacy Policy, and Content Policies. All laundry services are fulfilled by independent vetted local partners.
          </p>
          <p className="text-[#1C1C1C]">
            2026 © <strong className="font-bold">QUICKPRESS TECHNOLOGIES PRIVATE LIMITED</strong> • CIN:{" "}
            <span className="font-mono font-semibold">U96010UW2026PTC259787</span> • GSTIN:{" "}
            <span className="font-mono font-semibold">09AABCQ3390H1ZA</span>. All rights reserved.
          </p>
          <p className="text-[#4B5563]">
            Registered Office: C/O Dhani Ram, Jail Road Nagla Baini, Kasganj, Etah, Uttar Pradesh - 207123 • Grievance Desk:{" "}
            <a href="mailto:official.quickpress@gmail.com" className="text-[#1C1C1C] underline font-medium">
              official.quickpress@gmail.com
            </a>{" "}
            |{" "}
            <a href="tel:+919258730561" className="text-[#1C1C1C] underline font-medium">
              +91 9258730561
            </a>
          </p>
        </div>
      </div>
    </footer>
  );
}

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
import { APK_CUSTOMER_DOWNLOAD_URL, CUSTOMER_WEB_APP_URL } from "@/utils/mobileAppRedirect";

export function Footer({
  onNavigate,
  onOpenModal,
}: {
  onNavigate: (page: PageType) => void;
  onOpenModal: (type: ModalType) => void;
}) {
  const handleLinkNav = (e: React.MouseEvent<HTMLAnchorElement>, page: PageType) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    onNavigate(page);
  };

  return (
    <footer className="bg-[#F4F7F9] text-[#0C0C0C] font-sans border-t border-[#DDE5ED] pt-12 sm:pt-16 pb-24 md:pb-12 select-none">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Top 5-Column Layout on Light Surface */}
        <div className="grid grid-cols-2 md:grid-cols-5 gap-6 sm:gap-8 pb-10 sm:pb-12 border-b border-[#DDE5ED] text-left">
          <div className="col-span-2 md:col-span-1">
            <a
              href="/"
              onClick={(e) => handleLinkNav(e, "home")}
              className="text-2xl font-bold tracking-tight inline-flex items-center mb-4"
            >
              <span className="text-[#0C0C0C]">Quick</span>
              <span className="text-[#05AC5F]">Press</span>
            </a>
            <p className="text-sm text-[#4B5563] leading-relaxed">
              On-demand doorstep laundry &amp; dry cleaning marketplace in India.
            </p>
            <div className="space-y-2.5 text-sm pt-4 mt-4 border-t border-[#DDE5ED]">
              <a href="mailto:official.quickpress@gmail.com" className="text-[#048A4C] font-semibold block hover:underline">
                official.quickpress@gmail.com
              </a>
              <a href="tel:+919258730561" className="text-[#0C0C0C] font-medium block hover:text-[#048A4C]">
                +91 9258730561
              </a>
            </div>
          </div>

          <div>
            <h3 className="text-xs font-bold tracking-wider uppercase text-[#0C0C0C] mb-4">
              SUPPORT
            </h3>
            <ul className="space-y-2.5 text-sm text-[#333333]">
              <li>
                <a href="/contact" onClick={(e) => handleLinkNav(e, "contact")} className="hover:text-[#048A4C] inline-block">
                  Help &amp; Contact
                </a>
              </li>
              <li>
                <a href="/report-fraud" onClick={(e) => handleLinkNav(e, "report-fraud")} className="text-red-700 hover:underline inline-block font-medium">
                  Report Fraud
                </a>
              </li>
              <li>
                <a href="mailto:official.quickpress@gmail.com?subject=Grievance" className="hover:text-[#048A4C] inline-block">
                  Grievance Desk
                </a>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="text-xs font-bold tracking-wider uppercase text-[#0C0C0C] mb-4">
              COMPANY
            </h3>
            <ul className="space-y-2.5 text-sm text-[#333333]">
              <li>
                <a href="/about" onClick={(e) => handleLinkNav(e, "about")} className="hover:text-[#048A4C] inline-block">
                  About Us
                </a>
              </li>
              <li>
                <a href="/who-we-are" onClick={(e) => handleLinkNav(e, "who-we-are")} className="hover:text-[#048A4C] inline-block">
                  Who We Are
                </a>
              </li>
              <li>
                <a href="/careers" onClick={(e) => handleLinkNav(e, "careers")} className="hover:text-[#048A4C] inline-block">
                  Careers
                </a>
              </li>
              <li>
                <a href="/blog" onClick={(e) => handleLinkNav(e, "blog")} className="hover:text-[#048A4C] inline-block">
                  Blog &amp; Stories
                </a>
              </li>
              <li>
                <a href="/investor-relations" onClick={(e) => handleLinkNav(e, "investor-relations")} className="hover:text-[#048A4C] inline-block">
                  Investor Relations
                </a>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="text-xs font-bold tracking-wider uppercase text-[#0C0C0C] mb-4">
              LEGAL
            </h3>
            <ul className="space-y-2.5 text-sm text-[#333333]">
              <li>
                <a href="/privacy" onClick={(e) => handleLinkNav(e, "privacy")} className="hover:text-[#048A4C] inline-block">
                  Privacy Policy
                </a>
              </li>
              <li>
                <a href="/terms" onClick={(e) => handleLinkNav(e, "terms")} className="hover:text-[#048A4C] inline-block">
                  Terms &amp; Garment Policy
                </a>
              </li>
              <li>
                <a href="/b2b" onClick={(e) => handleLinkNav(e, "b2b-partner")} className="hover:text-[#048A4C] inline-block">
                  B2B Partner Terms
                </a>
              </li>
              <li>
                <a
                  href="#partner-onboarding"
                  onClick={(e) => {
                    e.preventDefault();
                    onOpenModal("partner");
                  }}
                  className="hover:text-[#048A4C] inline-block"
                >
                  Partner Onboarding
                </a>
              </li>
              <li>
                <a
                  href="#cookie-preferences"
                  onClick={(e) => {
                    e.preventDefault();
                    if (typeof window !== "undefined") {
                      window.dispatchEvent(new CustomEvent("qp:open-cookie-consent"));
                    }
                  }}
                  className="hover:text-[#048A4C] inline-block"
                >
                  Cookie Preferences
                </a>
              </li>
            </ul>
          </div>

          <div className="col-span-2 md:col-span-1">
            <h3 className="text-xs font-bold tracking-wider uppercase text-[#0C0C0C] mb-4">
              APPS &amp; SOCIAL
            </h3>
            <ul className="space-y-2.5 text-sm text-[#333333] mb-4">
              <li>
                <a
                  href={APK_CUSTOMER_DOWNLOAD_URL}
                  download
                  className="inline-flex items-center gap-2 font-medium hover:text-[#048A4C] transition-colors"
                >
                  <IconGooglePlay className="w-4 h-4 text-[#05AC5F] shrink-0" />
                  <span>Android APK</span>
                </a>
              </li>
              <li>
                <a
                  href={CUSTOMER_WEB_APP_URL}
                  onClick={(e) => handleGetStartedRedirect(e)}
                  className="inline-flex items-center gap-2 font-medium hover:text-[#048A4C] transition-colors"
                >
                  <IconApple className="w-4 h-4 text-[#0C0C0C] shrink-0" />
                  <span>iOS App</span>
                </a>
              </li>
            </ul>
            <div className="flex items-center gap-2">
              {[
                { name: "Instagram", href: "https://www.instagram.com/with.quickpress", icon: <IconInstagram className="w-4 h-4 text-[#0C0C0C]" /> },
                { name: "LinkedIn", href: "https://linkedin.com/company/quickpress", icon: <IconLinkedIn className="w-4 h-4 text-[#0C0C0C]" /> },
                { name: "YouTube", href: "https://youtube.com/@quickpress", icon: <IconYouTube className="w-4 h-4 text-[#0C0C0C]" /> },
              ].map((s) => (
                <a
                  key={s.name}
                  href={s.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={s.name}
                  className="w-9 h-9 rounded-full bg-white border border-[#DDE5ED] flex items-center justify-center hover:border-[#05AC5F] transition-colors"
                >
                  {s.icon}
                </a>
              ))}
            </div>
          </div>
        </div>

        {/* Clean Copyright */}
        <div className="pt-8 text-left text-xs text-[#666666]">
          <p className="text-[#0C0C0C] font-semibold">QuickPress © 2026. All rights reserved.</p>
        </div>
      </div>
    </footer>
  );
}

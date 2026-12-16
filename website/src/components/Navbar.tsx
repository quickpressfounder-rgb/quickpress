import React, { useState, useEffect } from "react";
import { Menu, X } from "lucide-react";
import logoLight from "@/assets/quickpress-logo.png";
import logoDark from "@/assets/quickpress-logo-dark.png";
import { PageType, ModalType } from "@/types";
import { handleGetStartedRedirect } from "@/utils/storeRedirect";

export function Logo({
  size = "md",
  dark = false,
  onClick,
}: {
  size?: "sm" | "md" | "lg";
  dark?: boolean;
  onClick?: () => void;
}) {
  const pixelHeight = size === "sm" ? 28 : size === "lg" ? 38 : 32;

  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center select-none group focus:outline-none cursor-pointer text-left shrink-0"
      aria-label="QuickPress Homepage"
    >
      <img
        src={dark ? logoDark : logoLight}
        alt="QuickPress"
        style={{
          height: `${pixelHeight}px`,
          maxHeight: `${pixelHeight}px`,
          width: "auto",
          maxWidth: size === "sm" ? "136px" : size === "lg" ? "190px" : "165px",
        }}
        className="w-auto object-contain"
      />
    </button>
  );
}

const NAV_LINKS = [
  { label: "Services", href: "#services" },
  { label: "QuickPress Plus", href: "#plus" },
  { label: "Ecosystem", href: "#ecosystem" },
  { label: "FAQs", href: "#faqs" },
];

export function Navbar({
  currentPage,
  onNavigate,
  onOpenModal,
}: {
  currentPage: PageType;
  onNavigate: (page: PageType) => void;
  onOpenModal: (type: ModalType) => void;
}) {
  const [isScrolled, setIsScrolled] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setIsScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const handleSectionClick = (href: string) => {
    setMobileMenuOpen(false);
    if (currentPage !== "home") {
      onNavigate("home");
      setTimeout(() => {
        document.querySelector(href)?.scrollIntoView({ behavior: "smooth" });
      }, 120);
      return;
    }
    document.querySelector(href)?.scrollIntoView({ behavior: "smooth" });
  };

  return (
    <header
      className={`fixed top-0 left-0 right-0 z-50 bg-white/95 backdrop-blur-md transition-all duration-200 ${
        isScrolled ? "border-b border-[#E5E7EB] shadow-2xs" : "border-b border-transparent"
      }`}
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-[72px] flex items-center justify-between gap-4">
        {/* Left Clean Black Brand Wordmark */}
        <button
          type="button"
          onClick={() => onNavigate("home")}
          className="text-2xl sm:text-[26px] font-bold tracking-tight inline-flex items-center cursor-pointer text-[#1C1C1C]"
          aria-label="QuickPress Home"
        >
          <span>Quick</span>
          <span className="text-[#05AC5F]">Press</span>
        </button>

        {/* Clean Black Text Navigation Links */}
        <nav className="hidden lg:flex items-center gap-8" aria-label="Main Navigation">
          {NAV_LINKS.map((item) => (
            <button
              key={item.href}
              type="button"
              onClick={() => handleSectionClick(item.href)}
              className="text-[14px] font-medium text-[#1C1C1C] hover:text-[#05AC5F] transition-colors cursor-pointer"
            >
              {item.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              onNavigate("b2b-partner");
            }}
            className="text-[14px] font-medium text-[#1C1C1C] hover:text-[#05AC5F] transition-colors cursor-pointer"
          >
            B2B Partner
          </button>
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              onNavigate("contact");
            }}
            className="text-[14px] font-medium text-[#1C1C1C] hover:text-[#05AC5F] transition-colors cursor-pointer"
          >
            Contact
          </button>
        </nav>

        {/* Right Clean Flat Actions (No Glows, No Extra Badges) */}
        <div className="flex items-center gap-3 shrink-0">
          {currentPage !== "home" && (
            <button
              type="button"
              onClick={() => onNavigate("home")}
              className="hidden sm:inline-flex items-center px-3.5 py-2 rounded-lg text-xs font-semibold border border-[#E5E7EB] bg-[#F8F9FA] text-[#1C1C1C] hover:bg-[#F3F4F6] transition-colors cursor-pointer"
            >
              ← Home
            </button>
          )}

          <button
            type="button"
            onClick={() => onOpenModal("partner")}
            className="hidden sm:inline-flex items-center px-4 py-2 rounded-lg text-[13px] font-semibold border border-[#D1D5DB] text-[#1C1C1C] hover:bg-[#F8F9FA] transition-colors cursor-pointer"
          >
            Partner With Us
          </button>

          <button
            type="button"
            onClick={() => handleGetStartedRedirect()}
            className="inline-flex items-center px-4 sm:px-5 py-2 rounded-lg text-[13px] font-semibold bg-[#05AC5F] hover:bg-[#048A4C] text-white transition-colors cursor-pointer"
          >
            Get App
          </button>

          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            className="lg:hidden p-2 rounded-lg border border-[#E5E7EB] bg-white text-[#1C1C1C] cursor-pointer"
            aria-label="Toggle Menu"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Simple Light Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="lg:hidden bg-white border-t border-[#E5E7EB] px-4 py-4 space-y-2 text-[#1C1C1C]">
          {NAV_LINKS.map((item) => (
            <button
              key={item.href}
              type="button"
              onClick={() => handleSectionClick(item.href)}
              className="w-full text-left px-3 py-2.5 rounded-lg text-sm font-medium hover:bg-[#F8F9FA] cursor-pointer block"
            >
              {item.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              onNavigate("b2b-partner");
            }}
            className="w-full text-left px-3 py-2.5 rounded-lg text-sm font-medium hover:bg-[#F8F9FA] cursor-pointer block"
          >
            B2B Commercial Laundry
          </button>
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              onOpenModal("partner");
            }}
            className="w-full text-left px-3 py-2.5 rounded-lg text-sm font-semibold text-[#048A4C] hover:bg-[#F8F9FA] cursor-pointer block"
          >
            Register Laundromat Partner
          </button>
        </div>
      )}
    </header>
  );
}

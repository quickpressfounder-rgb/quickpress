import React, { useState, useEffect } from "react";
import { Menu, X } from "lucide-react";
import logoLight from "@/assets/quickpress-logo.png";
import { PageType, ModalType } from "@/types";
import { handleGetStartedRedirect } from "@/utils/storeRedirect";

export function Logo({
  size = "md",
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
        src={logoLight}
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

const PRONTO_NAV = [
  { label: "Why us", href: "#why-us" },
  { label: "Live App", href: "#app-showcase" },
  { label: "How it works", href: "#how-it-works" },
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
    const onScroll = () => setIsScrolled(window.scrollY > 12);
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
      }, 150);
      return;
    }
    document.querySelector(href)?.scrollIntoView({ behavior: "smooth" });
  };

  // Top header removed cleanly on standalone editorial pages as requested
  if (
    currentPage === "home" ||
    currentPage === "about" ||
    currentPage === "contact" ||
    currentPage === "report-fraud" ||
    currentPage === "who-we-are" ||
    currentPage === "careers" ||
    currentPage === "blog" ||
    currentPage === "investor-relations" ||
    currentPage === "b2b-partner" ||
    currentPage === "terms" ||
    currentPage === "privacy"
  ) {
    return null;
  }

  return (
    <header
      className={`fixed top-0 left-0 right-0 z-50 h-[73px] bg-white/90 backdrop-blur-md border-b border-[#DDE5ED] transition-shadow duration-200 ${isScrolled ? "shadow-[0_4px_20px_rgba(12,12,12,0.04)]" : ""
        }`}
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-full flex items-center justify-between gap-4">
        {/* Left Brand Wordmark (Pronto Emerald Style) */}
        <button
          type="button"
          onClick={() => onNavigate("home")}
          className="text-2xl sm:text-[26px] font-bold tracking-tight inline-flex items-center cursor-pointer"
          aria-label="QuickPress Home"
        >
          <span className="text-[#0C0C0C]">Quick</span>
          <span className="text-[#05AC5F]">Press</span>
        </button>

        {/* Right Pronto Nav Links */}
        <div className="flex items-center gap-6">
          <nav className="hidden lg:flex items-center gap-7" aria-label="Primary Navigation">
            {PRONTO_NAV.map((item) => (
              <button
                key={item.href}
                type="button"
                onClick={() => handleSectionClick(item.href)}
                className="text-[14px] font-medium text-[#333333] hover:text-[#05AC5F] transition-colors cursor-pointer"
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
              className="text-[14px] font-medium text-[#333333] hover:text-[#05AC5F] transition-colors cursor-pointer"
            >
              B2B
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                onNavigate("contact");
              }}
              className="text-[14px] font-medium text-[#333333] hover:text-[#05AC5F] transition-colors cursor-pointer"
            >
              Contact
            </button>
          </nav>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate("home")}
              className="hidden sm:inline-flex items-center px-3.5 py-2 rounded-full text-xs font-semibold border border-[#DDE5ED] bg-[#F9FAFC] text-[#0C0C0C] hover:border-[#05AC5F] transition-colors cursor-pointer"
            >
              ← Home
            </button>

            <button
              type="button"
              onClick={() => onOpenModal("partner")}
              className="hidden sm:inline-flex items-center px-4 py-2 rounded-full text-[13px] font-semibold border border-[#DDE5ED] text-[#0C0C0C] hover:border-[#05AC5F] hover:text-[#048A4C] transition-colors cursor-pointer"
            >
              Partner With Us
            </button>

            <button
              type="button"
              onClick={() => handleGetStartedRedirect()}
              className="inline-flex items-center px-5 py-2 rounded-full text-[13px] font-semibold bg-[#05AC5F] hover:bg-[#048A4C] text-white transition-all hover:-translate-y-0.5 cursor-pointer"
            >
              Book Pickup
            </button>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              className="lg:hidden p-2 rounded-xl border border-[#DDE5ED] bg-[#F9FAFC] text-[#0C0C0C] cursor-pointer"
              aria-label="Toggle Menu"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>
      </div>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="lg:hidden bg-white border-t border-[#DDE5ED] px-4 py-4 space-y-1.5 text-[#0C0C0C] shadow-md">
          {PRONTO_NAV.map((item) => (
            <button
              key={item.href}
              type="button"
              onClick={() => handleSectionClick(item.href)}
              className="w-full text-left px-3.5 py-2.5 rounded-xl text-sm font-medium hover:bg-[#F9FAFC] cursor-pointer block"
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
            className="w-full text-left px-3.5 py-2.5 rounded-xl text-sm font-medium hover:bg-[#F9FAFC] cursor-pointer block"
          >
            B2B Laundry
          </button>
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              onNavigate("contact");
            }}
            className="w-full text-left px-3.5 py-2.5 rounded-xl text-sm font-medium hover:bg-[#F9FAFC] cursor-pointer block"
          >
            Contact Support
          </button>
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              onOpenModal("partner");
            }}
            className="w-full text-left px-3.5 py-2.5 rounded-xl text-sm font-semibold text-[#048A4C] hover:bg-[#F9FAFC] cursor-pointer block"
          >
            Partner With Us
          </button>
        </div>
      )}
    </header>
  );
}

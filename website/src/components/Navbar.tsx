import React, { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Menu, X, ArrowUpRight, MapPin } from "lucide-react";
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
        className="w-auto object-contain transition-transform duration-300 group-hover:scale-[1.03]"
      />
    </button>
  );
}

const HOME_NAV_LINKS = [
  { label: "Services", href: "#services" },
  { label: "QuickPress Plus", href: "#plus" },
  { label: "How It Works", href: "#how-it-works" },
  { label: "Apps", href: "#ecosystem" },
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
    const onScroll = () => {
      setIsScrolled(window.scrollY > 48);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const isHomeTop = currentPage === "home" && !isScrolled;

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
      className={`fixed top-0 left-0 right-0 z-50 transition-all duration-300 ${
        isHomeTop
          ? "bg-[#080C16]/65 backdrop-blur-xl border-b border-white/10 text-white"
          : "bg-white/92 backdrop-blur-xl border-b border-[#DDE5ED] text-[#0C0C0C] shadow-[0_4px_24px_rgba(12,12,12,0.04)]"
      }`}
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-[72px] flex items-center justify-between gap-4">
        {/* Left Brand Wordmark + Live City Pill */}
        <div className="flex items-center gap-3.5 min-w-0">
          <button
            type="button"
            onClick={() => onNavigate("home")}
            className="inline-flex items-center gap-2 cursor-pointer group shrink-0 focus:outline-none"
            aria-label="QuickPress Home"
          >
            <span className="text-2xl sm:text-[26px] font-black tracking-tight flex items-center">
              <span className={isHomeTop ? "text-white" : "text-[#0C0C0C]"}>Quick</span>
              <span className="text-[#05AC5F]">Press</span>
            </span>
          </button>

          <span
            className={`hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors ${
              isHomeTop
                ? "bg-white/8 border-white/15 text-emerald-300"
                : "bg-[#ECFDF5] border-[#A7F3D0] text-[#048A4C]"
            }`}
          >
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#05AC5F] opacity-75" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-[#05AC5F]" />
            </span>
            <MapPin className="w-3 h-3" />
            <span>Kasganj Live</span>
          </span>
        </div>

        {/* Center Navigation (Pronto Clarity) */}
        <nav className="hidden lg:flex items-center gap-7" aria-label="Main Navigation">
          {HOME_NAV_LINKS.map((item) => (
            <button
              key={item.href}
              type="button"
              onClick={() => handleSectionClick(item.href)}
              className={`text-[14px] font-medium transition-colors cursor-pointer ${
                isHomeTop
                  ? "text-slate-300 hover:text-white"
                  : "text-[#333333] hover:text-[#1E5EFF]"
              }`}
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
            className={`text-[14px] font-medium transition-colors cursor-pointer ${
              isHomeTop
                ? "text-slate-300 hover:text-white"
                : "text-[#333333] hover:text-[#1E5EFF]"
            }`}
          >
            B2B Laundry
          </button>
        </nav>

        {/* Right Actions */}
        <div className="flex items-center gap-2.5 shrink-0">
          {currentPage !== "home" && (
            <button
              type="button"
              onClick={() => onNavigate("home")}
              className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold border border-[#DDE5ED] bg-[#F9FAFC] text-[#0C0C0C] hover:border-[#05AC5F] transition-colors cursor-pointer"
            >
              ← Home
            </button>
          )}

          <button
            type="button"
            onClick={() => onOpenModal("partner")}
            className={`hidden sm:inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-[13px] font-semibold border transition-all cursor-pointer ${
              isHomeTop
                ? "border-white/20 text-white hover:bg-white/10"
                : "border-[#DDE5ED] text-[#0C0C0C] hover:border-[#1E5EFF] hover:text-[#1E5EFF]"
            }`}
          >
            Partner With Us
          </button>

          <button
            type="button"
            onClick={() => handleGetStartedRedirect()}
            className="inline-flex items-center gap-1.5 px-4 sm:px-5 py-2.5 rounded-full text-[13px] font-bold bg-[#05AC5F] hover:bg-[#048A4C] text-white shadow-[0_8px_24px_rgba(5,172,95,0.28)] transition-all hover:-translate-y-0.5 cursor-pointer"
          >
            <span>Book Pickup</span>
            <ArrowUpRight className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            className={`lg:hidden p-2 rounded-xl border transition-colors cursor-pointer ${
              isHomeTop
                ? "border-white/15 bg-white/8 text-white"
                : "border-[#DDE5ED] bg-[#F9FAFC] text-[#0C0C0C]"
            }`}
            aria-label="Toggle Menu"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Drawer */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.22 }}
            className={`lg:hidden border-t overflow-hidden ${
              isHomeTop
                ? "bg-[#080C16]/98 border-white/10 text-white"
                : "bg-white border-[#DDE5ED] text-[#0C0C0C]"
            }`}
          >
            <div className="px-4 py-4 space-y-2">
              {HOME_NAV_LINKS.map((item) => (
                <button
                  key={item.href}
                  type="button"
                  onClick={() => handleSectionClick(item.href)}
                  className="w-full text-left px-3.5 py-2.5 rounded-xl text-sm font-semibold hover:bg-[#05AC5F]/10 transition-colors cursor-pointer block"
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
                className="w-full text-left px-3.5 py-2.5 rounded-xl text-sm font-semibold hover:bg-[#05AC5F]/10 transition-colors cursor-pointer block"
              >
                B2B Commercial Laundry
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenModal("partner");
                }}
                className="w-full text-left px-3.5 py-2.5 rounded-xl text-sm font-semibold text-[#05AC5F] hover:bg-[#05AC5F]/10 transition-colors cursor-pointer block"
              >
                Register Laundromat / Join as Captain →
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}

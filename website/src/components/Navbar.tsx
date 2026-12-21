import React, { useEffect, useState } from "react";
import { Menu, X, ChevronRight, Download, Store } from "lucide-react";
import { PageType, ModalType } from "@/types";
import { handleGetStartedRedirect } from "@/utils/storeRedirect";
import { APK_CUSTOMER_DOWNLOAD_URL } from "@/utils/mobileAppRedirect";

export function Logo({
  size = "md",
  onClick,
}: {
  size?: "sm" | "md" | "lg";
  dark?: boolean;
  onClick?: () => void;
}) {
  const sizeClass =
    size === "sm"
      ? "text-lg sm:text-xl"
      : size === "lg"
      ? "text-2xl sm:text-3xl"
      : "text-xl sm:text-2xl";

  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center font-bold tracking-tight select-none focus:outline-none cursor-pointer text-left shrink-0 ${sizeClass}`}
      aria-label="QuickPress Homepage"
    >
      <span className="text-[#0C0C0C]">Quick</span>
      <span className="text-[#05AC5F]">Press</span>
    </button>
  );
}

const PRIMARY_NAV_ITEMS: Array<{ label: string; page: PageType }> = [
  { label: "Home", page: "home" },
  { label: "About", page: "about" },
  { label: "Who We Are", page: "who-we-are" },
  { label: "B2B Care", page: "b2b-partner" },
  { label: "Blog", page: "blog" },
  { label: "Careers", page: "careers" },
  { label: "Contact", page: "contact" },
];

const SECONDARY_MOBILE_ITEMS: Array<{ label: string; page: PageType }> = [
  { label: "Investor Relations", page: "investor-relations" },
  { label: "Report Fraud", page: "report-fraud" },
  { label: "Privacy Policy", page: "privacy" },
  { label: "Terms & Garment Care", page: "terms" },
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
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [currentPage]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileMenuOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [mobileMenuOpen]);

  const handleMobilePage = (page: PageType) => {
    setMobileMenuOpen(false);
    onNavigate(page);
  };

  return (
    <>
      <header className="sticky top-0 z-40 w-full bg-white/95 backdrop-blur-md border-b border-[#DDE5ED]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-14 sm:h-16 flex items-center justify-between gap-3">
          <Logo size="md" onClick={() => handleMobilePage("home")} />

          {/* Desktop Links */}
          <nav className="hidden lg:flex items-center gap-1" aria-label="Primary Navigation">
            {PRIMARY_NAV_ITEMS.map((item) => {
              const active = currentPage === item.page;
              return (
                <button
                  key={item.page}
                  type="button"
                  onClick={() => onNavigate(item.page)}
                  className={`px-3 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                    active
                      ? "bg-[#E8F5EE] text-[#048A4C] font-bold"
                      : "text-[#333333] hover:text-[#0C0C0C] hover:bg-[#F4F7F9]"
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Desktop Actions */}
          <div className="hidden lg:flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => onOpenModal("partner")}
              className="px-3.5 py-2 rounded-xl border border-[#DDE5ED] hover:border-[#05AC5F] bg-white text-xs font-semibold text-[#0C0C0C] transition-colors cursor-pointer"
            >
              Join as Partner
            </button>
            <button
              type="button"
              onClick={() => handleGetStartedRedirect()}
              className="px-4 py-2 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] text-white text-xs font-bold transition-colors cursor-pointer"
            >
              Book Pickup
            </button>
          </div>

          {/* Mobile Quick CTA + Menu Toggle */}
          <div className="flex lg:hidden items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => handleGetStartedRedirect()}
              className="px-3.5 py-2 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] text-white text-xs font-bold transition-colors cursor-pointer min-h-[38px]"
            >
              Order Now
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-expanded={mobileMenuOpen}
              aria-label={mobileMenuOpen ? "Close navigation menu" : "Open navigation menu"}
              className="w-10 h-10 rounded-xl border border-[#DDE5ED] bg-[#F9FAFC] text-[#0C0C0C] flex items-center justify-center hover:border-[#05AC5F] transition-colors cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Full-Height Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 top-14 sm:top-16 z-50 lg:hidden bg-white overflow-y-auto border-t border-[#DDE5ED]">
          <div className="px-4 py-5 pb-24 space-y-6">
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  handleGetStartedRedirect();
                }}
                className="flex items-center justify-center gap-2 px-4 py-3 rounded-2xl bg-[#05AC5F] text-white text-xs font-bold min-h-[46px] cursor-pointer"
              >
                <span>Open Customer App</span>
              </button>
              <a
                href={APK_CUSTOMER_DOWNLOAD_URL}
                download
                onClick={() => setMobileMenuOpen(false)}
                className="flex items-center justify-center gap-2 px-4 py-3 rounded-2xl bg-[#F9FAFC] border border-[#DDE5ED] text-[#0C0C0C] text-xs font-bold min-h-[46px]"
              >
                <Download className="w-4 h-4 text-[#05AC5F]" />
                <span>Customer APK</span>
              </a>
            </div>

            <div className="space-y-1">
              <p className="px-2 pb-1.5 text-[11px] font-bold uppercase tracking-wider text-[#666666]">
                Explore QuickPress
              </p>
              {PRIMARY_NAV_ITEMS.map((item) => {
                const active = currentPage === item.page;
                return (
                  <button
                    key={item.page}
                    type="button"
                    onClick={() => handleMobilePage(item.page)}
                    className={`w-full flex items-center justify-between px-3.5 py-3 rounded-2xl text-sm font-semibold text-left transition-colors cursor-pointer ${
                      active
                        ? "bg-[#E8F5EE] text-[#048A4C] font-bold"
                        : "text-[#0C0C0C] hover:bg-[#F4F7F9]"
                    }`}
                  >
                    <span>{item.label}</span>
                    <ChevronRight className={`w-4 h-4 ${active ? "text-[#048A4C]" : "text-[#9CA3AF]"}`} />
                  </button>
                );
              })}
            </div>

            <div className="rounded-2xl bg-[#F9FAFC] border border-[#DDE5ED] p-4 space-y-2.5">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#E8F5EE] text-[#048A4C] flex items-center justify-center shrink-0">
                  <Store className="w-4 h-4" />
                </div>
                <div>
                  <p className="text-xs font-bold text-[#0C0C0C]">Partner or Captain Onboarding</p>
                  <p className="text-[11px] text-[#666666]">Register your laundry hub or join delivery fleet</p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenModal("partner");
                  }}
                  className="px-3 py-2.5 rounded-xl bg-white border border-[#DDE5ED] text-xs font-bold text-[#0C0C0C] cursor-pointer"
                >
                  Join Partner / Rider
                </button>
                <a
                  href="/apks/QuickPress-Captain.apk"
                  download="QuickPress-Captain.apk"
                  onClick={() => setMobileMenuOpen(false)}
                  className="px-3 py-2.5 rounded-xl bg-white border border-[#DDE5ED] text-xs font-bold text-[#0C0C0C] text-center"
                >
                  Captain APK
                </a>
              </div>
            </div>

            <div className="space-y-1 pt-1 border-t border-[#DDE5ED]">
              <p className="px-2 pt-2 pb-1 text-[11px] font-bold uppercase tracking-wider text-[#666666]">
                Trust &amp; Policies
              </p>
              <div className="grid grid-cols-2 gap-2">
                {SECONDARY_MOBILE_ITEMS.map((item) => (
                  <button
                    key={item.page}
                    type="button"
                    onClick={() => handleMobilePage(item.page)}
                    className={`px-3 py-2.5 rounded-xl border text-xs font-semibold text-left cursor-pointer ${
                      currentPage === item.page
                        ? "border-[#05AC5F] bg-[#E8F5EE] text-[#048A4C]"
                        : "border-[#DDE5ED] bg-white text-[#333333]"
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

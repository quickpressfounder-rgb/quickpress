import React, { useState, useEffect, useRef } from "react";
import Lenis from "lenis";
import { MotionConfig, AnimatePresence, motion } from "framer-motion";
import { PageType, ModalType, ServiceInfo } from "@/types";
import { Navbar } from "@/components/Navbar";
import { Footer } from "@/components/Footer";
import { CookieBanner } from "@/components/CookieBanner";
import {
  PartnerModal,
  ContactModal,
  ServiceDetailModal,
  DownloadAppModal,
} from "@/components/Modals";
import { handleGetStartedRedirect } from "@/utils/storeRedirect";
import { applyHeadSeo } from "@/utils/seo";
import { apiUrl } from "@/utils/api";
import { trackPageView, trackEvent } from "@/utils/analytics";

interface LiveSeoPageOverride {
  slug: string;
  seoTitle?: string;
  metaDescription?: string;
  focusKeywords?: string;
}

// Pages
import { HomePage } from "@/pages/HomePage";
import { AboutPage } from "@/pages/AboutPage";
import { PrivacyPolicyPage } from "@/pages/PrivacyPolicyPage";
import { TermsPage } from "@/pages/TermsPage";
import { ContactPage } from "@/pages/ContactPage";
import { B2BPartnerPage } from "@/pages/B2BPartnerPage";
import { StorePage } from "@/pages/StorePage";
import { CityLandingPage } from "@/pages/CityLandingPage";
import { WhoWeArePage } from "@/pages/WhoWeArePage";
import { BlogPage } from "@/pages/BlogPage";
import { CareersPage } from "@/pages/CareersPage";
import { InvestorRelationsPage } from "@/pages/InvestorRelationsPage";
import { ReportFraudPage } from "@/pages/ReportFraudPage";

interface ToastState {
  show: boolean;
  message: string;
}

export default function App() {
  const [currentPage, setCurrentPage] = useState<PageType>("home");
  const [blogSlug, setBlogSlug] = useState<string>("");
  const [careerJobSlug, setCareerJobSlug] = useState<string>("");
  const [partnerStoreId, setPartnerStoreId] = useState<string>("");
  const [cityServiceFocus, setCityServiceFocus] = useState<"laundry" | "dry-cleaning" | "steam-iron" | "shoe-cleaning">("laundry");
  const [selectedCityName, setSelectedCityName] = useState<string>("All India");
  const [activeModal, setActiveModal] = useState<ModalType>(null);
  const [selectedService, setSelectedService] = useState<ServiceInfo | null>(null);
  const [seoOverrides, setSeoOverrides] = useState<Record<string, LiveSeoPageOverride>>({});
  const [toast, setToast] = useState<ToastState>({ show: false, message: "" });
  const lastTrackedRouteRef = useRef<string>("");

  const showToast = (message: string) => {
    setToast({ show: true, message });
    setTimeout(() => {
      setToast((prev) => ({ ...prev, show: false }));
    }, 4000);
  };

  const handleOpenModal = (modal: ModalType) => {
    if (modal === "booking") {
      handleGetStartedRedirect();
      return;
    }
    if (modal) {
      trackEvent("open_modal", { modal_name: modal });
    }
    setActiveModal(modal);
  };

  // Initialize buttery-smooth Lenis scrolling (desktop & touch safe)
  useEffect(() => {
    const lenis = new Lenis({
      duration: 1.05,
      easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
      smoothWheel: true,
    });
    let rafId = 0;
    const raf = (time: number) => {
      lenis.raf(time);
      rafId = requestAnimationFrame(raf);
    };
    rafId = requestAnimationFrame(raf);
    return () => {
      cancelAnimationFrame(rafId);
      lenis.destroy();
    };
  }, []);

  // Synchronize hash / pathname with current page
  useEffect(() => {
    const handleRouteSync = () => {
      const hash = window.location.hash.replace("#", "").toLowerCase();
      const path = window.location.pathname.replace(/^\//, "").toLowerCase();
      const target = hash || path;

      // 1. Detect Direct Store / Partner URLs: e.g. /store/PRT-186660 or /partner/PRT-186660
      const rawPath = window.location.pathname.replace(/^\/+/, "");
      const rawHash = window.location.hash.replace(/^#\/?/, "");
      const storeMatch =
        rawPath.match(/^(?:store|partner)\/([a-zA-Z0-9_-]+)/i) ||
        rawHash.match(/^(?:store|partner)\/([a-zA-Z0-9_-]+)/i) ||
        window.location.search.match(/[?&]partner(?:Id)?=([a-zA-Z0-9_-]+)/i) ||
        window.location.search.match(/[?&]store(?:Id)?=([a-zA-Z0-9_-]+)/i);

      if (storeMatch && storeMatch[1]) {
        const id = decodeURIComponent(storeMatch[1]);
        setPartnerStoreId(id);
        setCurrentPage("store");
        return;
      }

      if (
        target === "b2b" ||
        target === "b2b-partner" ||
        target === "b2b/login" ||
        target === "b2b-login" ||
        target === "b2b/portal" ||
        target === "b2b-portal" ||
        path.startsWith("b2b") ||
        rawHash.startsWith("b2b")
      ) {
        setCurrentPage("b2b-partner");
        return;
      }

      // 3. Remove Programmatic Mock Cities — Route directly to clean Home
      const cityMatch = target.match(
        /^(?:laundry|dry-cleaning|steam-ironing|shoe-cleaning|wash-fold)(?:-service|-services)?-in-([a-zA-Z0-9_-]+)/i
      );

      if (
        cityMatch ||
        target === "india" ||
        target === "all-india" ||
        target === "laundry-india" ||
        target === "laundry-service-india"
      ) {
        setCurrentPage("home");
        return;
      }

      // 4. Statutory Legal Page Direct Routing
      if (
        target === "refund" ||
        target === "cancellation-refund-policy" ||
        target === "refund-policy" ||
        target === "garment-care" ||
        target === "garment-care-policy" ||
        target === "fabric-care" ||
        target === "pickup" ||
        target === "cookie" ||
        target === "cookie-policy" ||
        target === "grievance" ||
        target === "grievance-redressal" ||
        target === "nodal" ||
        target === "partner-standards"
      ) {
        setCurrentPage("terms");
        return;
      }

      // 5. Information Pages Route Aliases (Zomato-Style)
      if (target === "who-we-are" || target === "whoweare" || target === "who") {
        setCurrentPage("who-we-are");
        return;
      }

      const blogPathMatch =
        rawPath.match(/^(?:blog|blogs|stories)\/([^/?#]+)/i) ||
        rawHash.match(/^(?:blog|blogs|stories)\/([^/?#]+)/i);
      if (blogPathMatch && blogPathMatch[1]) {
        setBlogSlug(decodeURIComponent(blogPathMatch[1]));
        setCurrentPage("blog");
        return;
      }

      if (target === "blog" || target === "blogs" || target === "stories") {
        setBlogSlug("");
        setCurrentPage("blog");
        return;
      }

      const careerPathMatch =
        rawPath.match(/^(?:careers|work-with-us|jobs)\/([^/?#]+)/i) ||
        rawHash.match(/^(?:careers|work-with-us|jobs)\/([^/?#]+)/i);
      if (careerPathMatch && careerPathMatch[1]) {
        setCareerJobSlug(decodeURIComponent(careerPathMatch[1]));
        setCurrentPage("careers");
        return;
      }

      if (target === "careers" || target === "work-with-us" || target === "jobs" || target === "workwithus") {
        setCareerJobSlug("");
        setCurrentPage("careers");
        return;
      }

      if (target === "investor-relations" || target === "investors" || target === "investor" || target === "ir") {
        setCurrentPage("investor-relations");
        return;
      }

      if (target === "report-fraud" || target === "fraud" || target === "reportfraud" || target === "security") {
        setCurrentPage("report-fraud");
        return;
      }

      const validPages: PageType[] = [
        "home",
        "about",
        "contact",
        "privacy",
        "terms",
        "b2b-partner",
        "city-landing",
        "store",
        "who-we-are",
        "blog",
        "careers",
        "investor-relations",
        "report-fraud",
      ];
      if (validPages.includes(target as PageType)) {
        setCurrentPage(target as PageType);
      }
    };

    handleRouteSync();
    window.addEventListener("hashchange", handleRouteSync);
    window.addEventListener("popstate", handleRouteSync);
    return () => {
      window.removeEventListener("hashchange", handleRouteSync);
      window.removeEventListener("popstate", handleRouteSync);
    };
  }, []);

  // Fetch Admin-editable SEO page metadata overrides so SPA head matches crawler SSR HTML
  useEffect(() => {
    let cancelled = false;
    fetch(apiUrl("/api/seo/pages"))
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data || !Array.isArray(data.pages)) return;
        const map: Record<string, LiveSeoPageOverride> = {};
        for (const item of data.pages) {
          if (item?.slug) {
            map[String(item.slug).toLowerCase()] = item;
          }
        }
        setSeoOverrides(map);
      })
      .catch(() => {
        // Fallback silently to default page SEO config
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Global Zomato-Style Scroll-Driven Reveal Observer across all pages
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-revealed");
          }
        });
      },
      {
        threshold: 0.08,
        rootMargin: "0px 0px -40px 0px",
      }
    );

    const timer = setTimeout(() => {
      const revealElements = document.querySelectorAll(".reveal-on-scroll");
      revealElements.forEach((el) => observer.observe(el));
    }, 80);

    return () => {
      clearTimeout(timer);
      observer.disconnect();
    };
  }, [currentPage]);

  // Track SPA page views cleanly after route sync and document.title updates settle
  useEffect(() => {
    const routeKey = `${currentPage}|${blogSlug}|${careerJobSlug}|${partnerStoreId}`;
    const timer = setTimeout(() => {
      if (lastTrackedRouteRef.current === routeKey) return;
      lastTrackedRouteRef.current = routeKey;
      trackPageView(currentPage);
    }, 60);
    return () => clearTimeout(timer);
  }, [currentPage, blogSlug, careerJobSlug, partnerStoreId]);

  useEffect(() => {
    if (currentPage === "blog" || (currentPage === "careers" && careerJobSlug)) return;
    const seoByPage: Partial<Record<PageType, { title: string; description: string; path: string }>> = {
      home: {
        title: "QuickPress — India's Fastest 24-Hour Laundry & Dry Cleaning Network",
        description:
          "On-demand doorstep laundry, steam ironing, dry cleaning, and sneaker spa across India with hyperlocal 24-hour turnaround.",
        path: "/",
      },
      about: {
        title: "About QuickPress — Rebuilding India's Garment Care Infrastructure",
        description: "Learn how QuickPress connects households and local laundry hubs across India.",
        path: "/about",
      },
      "who-we-are": {
        title: "Who We Are | QuickPress",
        description: "Meet the team, story, and mission behind QuickPress.",
        path: "/who-we-are",
      },
      "b2b-partner": {
        title: "QuickPress B2B & Commercial Laundry Partnerships",
        description: "Partner with QuickPress for hotel, salon, hospital, and enterprise laundry operations.",
        path: "/b2b",
      },
      careers: {
        title: "Careers at QuickPress | Build India's Laundry OS",
        description: "Explore open roles in engineering, operations, and growth at QuickPress.",
        path: "/careers",
      },
      contact: {
        title: "Contact QuickPress Support & Partnerships",
        description: "Get in touch with QuickPress customer care, partner onboarding, and press desk.",
        path: "/contact",
      },
      "investor-relations": {
        title: "Investor Relations | QuickPress",
        description: "QuickPress growth metrics, governance, and investor relations overview.",
        path: "/investor-relations",
      },
      privacy: {
        title: "Privacy Policy | QuickPress",
        description: "QuickPress privacy practices, data security, and user rights.",
        path: "/privacy",
      },
      terms: {
        title: "Terms & Conditions | QuickPress",
        description: "QuickPress service terms, garment care policies, and legal disclosures.",
        path: "/terms",
      },
    };
    const slugLookup: Partial<Record<PageType, string>> = {
      about: "about",
      "who-we-are": "who-we-are",
      "b2b-partner": "b2b",
      careers: "careers",
      contact: "contact",
      "investor-relations": "investor-relations",
      privacy: "privacy",
      terms: "terms",
    };
    const meta = seoByPage[currentPage];
    const override = slugLookup[currentPage] ? seoOverrides[slugLookup[currentPage]!] : undefined;
    if (meta) {
      applyHeadSeo({
        title: override?.seoTitle?.trim() || meta.title,
        description: override?.metaDescription?.trim() || meta.description,
        keywords: override?.focusKeywords?.trim() || undefined,
        canonicalPath: meta.path,
      });
    }
  }, [currentPage, seoOverrides, careerJobSlug]);

  const navigateTo = (page: PageType) => {
    setCurrentPage(page);
    if (page !== "blog") setBlogSlug("");
    if (page !== "careers") setCareerJobSlug("");
    const routePathMap: Partial<Record<PageType, string>> = {
      home: "/",
      blog: "/blog",
      about: "/about",
      "who-we-are": "/who-we-are",
      contact: "/contact",
      privacy: "/privacy",
      terms: "/terms",
      "b2b-partner": "/b2b",
      careers: "/careers",
      "investor-relations": "/investor-relations",
      "report-fraud": "/report-fraud",
    };
    const nextPath = routePathMap[page] || `/#${page}`;
    if (window.location.pathname + window.location.hash !== nextPath) {
      window.history.pushState(null, "", nextPath);
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleSelectService = (service: ServiceInfo) => {
    setSelectedService(service);
    setActiveModal("service_detail");
  };

  return (
    <MotionConfig reducedMotion="user">
    <div className="min-h-screen bg-white text-[#0C0C0C] font-sans antialiased flex flex-col selection:bg-[#05AC5F]/20 selection:text-[#048A4C]">
      {/* Toast Notification */}
      {toast.show && (
        <div className="fixed bottom-6 right-6 z-50 bg-white text-[#0C0C0C] text-xs font-semibold px-5 py-3.5 rounded-2xl shadow-lg border border-[#DDE5ED] flex items-center gap-2.5">
          <span className="w-2 h-2 rounded-full bg-[#05AC5F]" />
          <span>{toast.message}</span>
        </div>
      )}

      {/* Global Navigation Header */}
      <Navbar
        currentPage={currentPage}
        onNavigate={navigateTo}
        onOpenModal={handleOpenModal}
      />

      {/* Primary Page Outlet with Smooth Framer Motion Crossfade */}
      <main className="flex-grow">
        <AnimatePresence mode="wait">
        <motion.div
          key={currentPage}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
        >
          {currentPage === "home" && (
            <HomePage
              onNavigate={navigateTo}
              onOpenModal={handleOpenModal}
              onSelectService={handleSelectService}
              onShowToast={showToast}
            />
          )}

          {currentPage === "about" && (
            <AboutPage
              onNavigate={navigateTo}
              onOpenModal={handleOpenModal}
            />
          )}

          {currentPage === "privacy" && (
            <PrivacyPolicyPage
              onNavigate={navigateTo}
              onOpenModal={handleOpenModal}
            />
          )}

          {currentPage === "contact" && (
            <ContactPage
              onNavigate={navigateTo}
              onOpenModal={handleOpenModal}
            />
          )}

          {currentPage === "terms" && (
            <TermsPage
              onNavigate={navigateTo}
              onOpenModal={handleOpenModal}
            />
          )}

          {currentPage === "b2b-partner" && (
            <B2BPartnerPage
              onNavigate={navigateTo}
              onOpenModal={handleOpenModal}
            />
          )}

          {currentPage === "city-landing" && (
            <CityLandingPage
              onOpenModal={handleOpenModal}
              serviceFocus={cityServiceFocus}
              cityName={selectedCityName}
            />
          )}

          {currentPage === "store" && (
            <StorePage
              partnerId={partnerStoreId || "PRT-QUICK"}
              onOpenModal={handleOpenModal}
              onShowToast={showToast}
              onNavigateHome={() => navigateTo("home")}
            />
          )}

          {currentPage === "who-we-are" && (
            <WhoWeArePage
              onNavigate={navigateTo}
              onOpenModal={handleOpenModal}
            />
          )}

          {currentPage === "blog" && (
            <BlogPage
              initialSlug={blogSlug}
              onSlugChange={(nextSlug) => {
                setBlogSlug(nextSlug);
                const targetUrl = nextSlug ? `/blog/${encodeURIComponent(nextSlug)}` : "/blog";
                if (window.location.pathname !== targetUrl) {
                  window.history.pushState(null, "", targetUrl);
                }
              }}
              onNavigate={navigateTo}
              onOpenModal={handleOpenModal}
            />
          )}

          {currentPage === "careers" && (
            <CareersPage
              initialJobSlug={careerJobSlug}
              onJobSlugChange={(nextSlug) => {
                setCareerJobSlug(nextSlug);
                const targetUrl = nextSlug ? `/careers/${encodeURIComponent(nextSlug)}` : "/careers";
                if (window.location.pathname !== targetUrl) {
                  window.history.pushState(null, "", targetUrl);
                }
              }}
              onNavigate={navigateTo}
              onOpenModal={handleOpenModal}
            />
          )}

          {currentPage === "investor-relations" && (
            <InvestorRelationsPage
              onNavigate={navigateTo}
              onOpenModal={handleOpenModal}
            />
          )}

          {currentPage === "report-fraud" && (
            <ReportFraudPage
              onNavigate={navigateTo}
              onOpenModal={handleOpenModal}
            />
          )}
        </motion.div>
        </AnimatePresence>
      </main>

      {/* Cookie Consent Banner */}
      <CookieBanner onNavigate={navigateTo} />

      {/* Global Multi-Column Footer */}
      <Footer onNavigate={navigateTo} onOpenModal={handleOpenModal} />

      {/* Interactive Modals */}
      <PartnerModal
        isOpen={activeModal === "partner"}
        onClose={() => setActiveModal(null)}
        onShowToast={showToast}
      />

      <ContactModal
        isOpen={activeModal === "contact"}
        onClose={() => setActiveModal(null)}
        onSuccess={() => {
          setActiveModal(null);
          showToast("Thank you! Your message has been sent to official.quickpress@gmail.com.");
        }}
      />

      {activeModal === "service_detail" && selectedService && (
        <ServiceDetailModal
          service={selectedService}
          onClose={() => setActiveModal(null)}
          onBook={(_serviceId) => {
            setActiveModal(null);
            handleGetStartedRedirect();
          }}
        />
      )}

      <DownloadAppModal
        isOpen={activeModal === "download_app"}
        onClose={() => setActiveModal(null)}
        onShowToast={showToast}
      />
    </div>
    </MotionConfig>
  );
}

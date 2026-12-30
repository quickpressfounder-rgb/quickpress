import React, { useState, useEffect, useRef } from "react";
import { MotionConfig, AnimatePresence, motion } from "framer-motion";
import { PageType, ModalType, ServiceInfo } from "@/types";
import { Footer } from "@/components/Footer";
import { CookieBanner } from "@/components/CookieBanner";
import {
  PartnerModal,
  ContactModal,
  ServiceDetailModal,
  DownloadAppModal,
} from "@/components/Modals";
import { handleGetStartedRedirect } from "@/utils/storeRedirect";
import { APK_CUSTOMER_DOWNLOAD_URL } from "@/utils/mobileAppRedirect";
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
import { NotFoundPage } from "@/pages/NotFoundPage";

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

  // Native browser compositor scrolling stays active (zero wheel/RAF lag)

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

      if (target === "faqs" || target === "faq") {
        setCurrentPage("home");
        setTimeout(() => {
          document.getElementById("faqs")?.scrollIntoView({ behavior: "smooth" });
        }, 120);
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
      if (!target) {
        setCurrentPage("home");
      } else if (validPages.includes(target as PageType)) {
        setCurrentPage(target as PageType);
      } else if (path && !validPages.includes(path as PageType)) {
        setCurrentPage("not-found");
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

  // Section reveal animations are CSS/GPU composited cleanly without DOM walker overhead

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

    const citySlug = selectedCityName
      ? selectedCityName.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-")
      : "india";
    const seoByPage: Partial<
      Record<
        PageType,
        {
          title: string;
          description: string;
          keywords: string;
          path: string;
          schemaType: string;
          navLabel: string;
        }
      >
    > = {
      home: {
        title: "QuickPress | On-Demand Laundry, Steam Ironing & Dry Cleaning Marketplace",
        description:
          "QuickPress (QUICKPRESS TECHNOLOGIES PRIVATE LIMITED) connects households and businesses with vetted local laundromat partners for 15-minute express doorstep pickup, OTP bag tagging, and 24-hour delivery.",
        keywords:
          "QuickPress, QuickPress laundry, doorstep laundry pickup, steam ironing near me, dry cleaning Kasganj, wash and fold India",
        path: "/",
        schemaType: "WebPage",
        navLabel: "Home",
      },
      about: {
        title: "About QuickPress — Founder Himanshu Pal & Marketplace Mission",
        description:
          "Learn how QuickPress (QUICKPRESS TECHNOLOGIES PRIVATE LIMITED) was built in Kasganj by Founder & CEO Himanshu Pal to modernize neighborhood garment care with 15-minute pickup and OTP tracking.",
        keywords:
          "About QuickPress, Himanshu Pal QuickPress, Himanshu Baghel, QUICKPRESS TECHNOLOGIES PRIVATE LIMITED, Kasganj startup",
        path: "/about",
        schemaType: "AboutPage",
        navLabel: "About Us",
      },
      "who-we-are": {
        title: "Who We Are | Problems We Solve & Marketplace Architecture — QuickPress",
        description:
          "How QuickPress solves missed pickups, garment mix-ups, and fragmented billing through vetted partner hubs, OTP custody, and transparent digital tax invoices.",
        keywords:
          "Who We Are QuickPress, QuickPress story, OTP bag tagging, local laundry partners India",
        path: "/who-we-are",
        schemaType: "AboutPage",
        navLabel: "Who We Are",
      },
      "b2b-partner": {
        title: "QuickPress B2B & Commercial Laundry Contracts (SAC 9997)",
        description:
          "Partner with QuickPress for hotel, hospital, hostel, salon, and corporate laundry logistics with scheduled pickups, batch weigh-ins, and SAC 9997 GST invoices.",
        keywords:
          "QuickPress B2B laundry, commercial laundry contracts India, hotel laundry service, hospital linen laundry SAC 9997",
        path: "/b2b",
        schemaType: "WebPage",
        navLabel: "B2B Laundry",
      },
      careers: {
        title: "Careers at QuickPress | Build Hyperlocal Laundry Infrastructure",
        description:
          "Explore live job openings across engineering, hub operations, and partner growth at QUICKPRESS TECHNOLOGIES PRIVATE LIMITED.",
        keywords: "QuickPress careers, QuickPress jobs, Kasganj tech jobs, startup operations roles India",
        path: "/careers",
        schemaType: "CollectionPage",
        navLabel: "Careers",
      },
      contact: {
        title: "Contact QuickPress Support, Partner Onboarding & Captain Desk",
        description:
          "Reach QuickPress customer support, grievance redressal desk (official.quickpress@gmail.com), partner onboarding, or B2B logistics team.",
        keywords: "QuickPress contact, QuickPress helpline, QuickPress support email, partner onboarding inquiry",
        path: "/contact",
        schemaType: "ContactPage",
        navLabel: "Contact Us",
      },
      "investor-relations": {
        title: "Investor Relations & Governance | QUICKPRESS TECHNOLOGIES PRIVATE LIMITED",
        description:
          "Asset-light 3-sided marketplace unit economics, governance disclosures (CIN: U96010UW2026PTC259787), and institutional investor inquiry desk.",
        keywords: "QuickPress Investor Relations, QUICKPRESS TECHNOLOGIES PRIVATE LIMITED, CIN U96010UW2026PTC259787",
        path: "/investor-relations",
        schemaType: "WebPage",
        navLabel: "Investor Relations",
      },
      "report-fraud": {
        title: "Report Fraud & Security Vigilance Desk | QuickPress",
        description:
          "Report suspicious payment links, fake recruitment offers, or unauthorized impersonation directly to the QuickPress Vigilance & Security Desk.",
        keywords: "Report Fraud QuickPress, QuickPress security desk, fake job alert QuickPress",
        path: "/report-fraud",
        schemaType: "WebPage",
        navLabel: "Report Fraud",
      },
      privacy: {
        title: "Privacy Policy (DPDP Act 2023) | QuickPress",
        description:
          "QuickPress privacy policy, DPDP Act 2023 compliance, cookie consent controls, data retention, and user grievance redressal.",
        keywords: "QuickPress Privacy Policy, DPDP Act 2023 laundry app, QuickPress data fiduciary",
        path: "/privacy",
        schemaType: "WebPage",
        navLabel: "Privacy Policy",
      },
      terms: {
        title: "Terms of Service, Garment Care & Cancellation Policy | QuickPress",
        description:
          "QuickPress user terms, cancellation rules, OTP pickup/delivery custody verification, partner standards, and 3-tier grievance redressal.",
        keywords: "QuickPress Terms of Service, QuickPress cancellation refund policy, garment care policy",
        path: "/terms",
        schemaType: "WebPage",
        navLabel: "Terms & Policies",
      },
      "city-landing": {
        title: `Laundry, Steam Iron & Dry Cleaning in ${selectedCityName} | QuickPress`,
        description: `15-minute express doorstep laundry pickup, OTP bag tagging, steam ironing, and dry cleaning in ${selectedCityName} via vetted QuickPress local partners.`,
        keywords: `QuickPress ${selectedCityName}, laundry service in ${selectedCityName}, dry cleaning ${selectedCityName}, steam ironing ${selectedCityName}`,
        path:
          citySlug === "all-india" || citySlug === "india"
            ? "/laundry-services-in-india"
            : `/laundry-service-in-${citySlug}`,
        schemaType: "WebPage",
        navLabel: selectedCityName,
      },
      store: {
        title: `Verified Partner Store ${partnerStoreId} | QuickPress Marketplace`,
        description: `Browse live garment care services, rates, and QR booking for QuickPress partner store ${partnerStoreId}.`,
        keywords: `QuickPress store ${partnerStoreId}, verified laundromat QuickPress`,
        path: `/store/${encodeURIComponent(partnerStoreId || "store")}`,
        schemaType: "WebPage",
        navLabel: `Store ${partnerStoreId}`,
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
      const resolvedTitle = override?.seoTitle?.trim() || meta.title;
      const resolvedDescription = override?.metaDescription?.trim() || meta.description;
      const canonicalUrl = `https://withquickpress.com${meta.path === "/" ? "/" : meta.path}`;
      applyHeadSeo({
        title: resolvedTitle,
        description: resolvedDescription,
        keywords: override?.focusKeywords?.trim() || meta.keywords,
        canonicalPath: meta.path,
        jsonLd: [
          {
            "@context": "https://schema.org",
            "@type": meta.schemaType,
            name: resolvedTitle,
            description: resolvedDescription,
            url: canonicalUrl,
            isPartOf: { "@id": "https://withquickpress.com/#website" },
            about: { "@id": "https://withquickpress.com/#organization" },
          },
          {
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            itemListElement: [
              { "@type": "ListItem", position: 1, name: "Home", item: "https://withquickpress.com/" },
              ...(meta.path !== "/"
                ? [{ "@type": "ListItem", position: 2, name: meta.navLabel, item: canonicalUrl }]
                : []),
            ],
          },
        ],
      });
    }
  }, [currentPage, seoOverrides, careerJobSlug, selectedCityName, partnerStoreId]);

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

          {currentPage === "not-found" && (
            <NotFoundPage
              onNavigate={navigateTo}
              onOpenModal={handleOpenModal}
            />
          )}
        </motion.div>
        </AnimatePresence>
      </main>

      {/* Cookie Consent Banner */}
      <CookieBanner onNavigate={navigateTo} />

      {/* Mobile Sticky Bottom Quick-Action Bar */}
      {!activeModal && (
        <div className="fixed bottom-0 left-0 right-0 z-30 md:hidden bg-white/95 backdrop-blur-md border-t border-[#DDE5ED] px-3 py-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))]">
          <div className="grid grid-cols-2 gap-2">
            <a
              href={APK_CUSTOMER_DOWNLOAD_URL}
              download="QuickPress-Customer.apk"
              className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-[#F9FAFC] border border-[#DDE5ED] text-[#0C0C0C] text-xs font-bold"
            >
              <span>Download APK</span>
            </a>
            <button
              type="button"
              onClick={() => handleGetStartedRedirect()}
              className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-[#05AC5F] text-white text-xs font-bold cursor-pointer"
            >
              <span>Book Pickup Now</span>
            </button>
          </div>
        </div>
      )}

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

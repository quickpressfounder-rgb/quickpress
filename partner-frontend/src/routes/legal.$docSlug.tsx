import { createFileRoute, Link, useNavigate, useParams } from "@tanstack/react-router";
import {
  ArrowLeft,
  ChevronRight,
  ExternalLink,
  FileText,
  Globe,
  Mail,
  Printer,
  Share2,
  ShieldCheck,
} from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { apiGetJson } from "../api/core/transport";
import { errorMessageOf } from "../api/core/errors";
import { useLanguage } from "../lib/i18n";

export interface PublicLegalDoc {
  slug: string;
  title: string;
  currentVersion: string;
  effectiveDate: string;
  summary: string;
  content: string;
  publishedAt?: string;
}

export const Route = createFileRoute("/legal/$docSlug")({
  head: ({ params }) => {
    const slugTitles: Record<string, string> = {
      "privacy-policy": "Privacy Policy — QuickPress Partner",
      "partner-agreement": "Partner Merchant Agreement & SLA — QuickPress",
      "terms-of-service": "Terms of Service — QuickPress",
      "terms": "Terms of Service — QuickPress",
      "cancellation-refund-policy": "Cancellation & Quality SLA Policy — QuickPress",
      "garment-care-policy": "Garment Care & Defect Inspection Policy — QuickPress",
      "cookie-policy": "Cookie & Tracking Policy — QuickPress",
      "grievance-redressal": "Grievance Officer & Statutory Compliance — QuickPress",
    };
    const title = slugTitles[params.docSlug] || "Legal Documentation — QuickPress Partner";
    return {
      meta: [
        { title },
        {
          name: "description",
          content: "Official compliance, merchant agreement, terms and privacy policy for QuickPress Laundromat Partners.",
        },
      ],
    };
  },
  component: PartnerLegalDocScreen,
});

function PartnerLegalDocScreen() {
  const { t } = useLanguage();
  const { docSlug } = useParams({ from: "/legal/$docSlug" });
  const navigate = useNavigate();
  const [doc, setDoc] = useState<PublicLegalDoc | null>(null);
  const [companyProfile, setCompanyProfile] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiGetJson<any>("/api/public/company-legal-profile", { anonymous: true })
      .then((res) => setCompanyProfile(res))
      .catch(() => null);
  }, []);

  useEffect(() => {
    setLoading(true);
    setError(null);
    apiGetJson<PublicLegalDoc>(`/api/public/legal/${docSlug}`, { anonymous: true })
      .then((data) => {
        if (data && (data.content || data.title)) {
          setDoc(data);
        } else {
          throw new Error(
            t("Document content unavailable", "Document content unavailable")
          );
        }
      })
      .catch((err) => {
        setError(
          errorMessageOf(
            err,
            t("Failed to load legal document", "Failed to load legal document"),
          ),
        );
      })
      .finally(() => setLoading(false));
  }, [docSlug]);

  const handlePrint = () => {
    if (typeof window !== "undefined") {
      window.print();
    }
  };

  const handleOpenWebsite = () => {
    const targetMap: Record<string, string> = {
      "privacy-policy": "#privacy",
      "partner-agreement": "#partner",
      "terms-of-service": "#terms",
      "terms": "#terms",
      "cancellation-refund-policy": "#refund",
      "garment-care-policy": "#garment-care",
      "cookie-policy": "#cookie",
      "grievance-redressal": "#grievance",
    };
    const targetHash = targetMap[docSlug] || "#terms";
    const webUrl = `https://withquickpress.com/${targetHash}`;
    window.open(webUrl, "_blank", "noopener,noreferrer");
  };

  const legalPolicies = [
    {
      slug: "partner-agreement",
      label: t("Partner Agreement & SLA", "Partner Agreement & SLA"),
    },
    { slug: "privacy-policy", label: t("Privacy Policy", "Privacy Policy") },
    { slug: "terms-of-service", label: t("Terms of Service", "Terms of Service") },
    {
      slug: "cancellation-refund-policy",
      label: t("Cancellation & SLA", "Cancellation & SLA"),
    },
    {
      slug: "garment-care-policy",
      label: t("Garment Care & Defects", "Garment Care & Defects"),
    },
    {
      slug: "grievance-redressal",
      label: t("Grievance Officer", "Grievance Officer"),
    },
  ];

  return (
    <div className="min-h-screen bg-[#F6F7F9] text-zinc-950 pb-24 font-sans">
      {/* Sticky Unified Top Header */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-zinc-200/80">
        <div className="app-header-safe mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => {
                if (window.history.length > 1) {
                  window.history.back();
                } else {
                  navigate({ to: "/profile" });
                }
              }}
              className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl border border-zinc-200 bg-[#F6F7F9] text-zinc-800 hover:bg-zinc-100 active:scale-95 transition cursor-pointer"
              aria-label={t("Back", "Back")}
            >
              <ArrowLeft className="size-4" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-sm sm:text-base font-extrabold tracking-tight text-zinc-950 truncate">
                  QuickPress <span className="text-[#0055FF]">Legal</span>
                </span>
                <span className="hidden sm:inline-flex items-center rounded-full bg-[#0055FF]/10 border border-[#0055FF]/20 px-2 py-0.5 text-[10px] font-bold text-[#0055FF]">
                  {t("Partner Policy", "Partner Policy")}
                </span>
              </div>
              <p className="text-[11px] text-zinc-500 font-medium truncate">
                {doc?.title || t("Legal Document", "Legal Document")}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                const shareUrl = typeof window !== "undefined" ? window.location.href : `https://withquickpress.com/#${docSlug}`;
                if (navigator.share) {
                  navigator.share({ title: doc?.title || "QuickPress Policy", url: shareUrl }).catch(() => undefined);
                } else if (navigator.clipboard) {
                  navigator.clipboard.writeText(shareUrl).then(() => toast.success(t("Policy link copied", "Policy link copied"))).catch(() => undefined);
                }
              }}
              aria-label="Share Policy"
              className="inline-flex size-9 sm:size-auto items-center justify-center gap-1.5 rounded-xl border border-zinc-200 bg-white sm:px-3 sm:py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 transition cursor-pointer"
            >
              <Share2 className="size-3.5" />
              <span className="hidden md:inline">{t("Share", "Share")}</span>
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="hidden sm:inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 transition cursor-pointer"
            >
              <Printer className="size-3.5" />
              <span>{t("Print", "Print")}</span>
            </button>
            <button
              type="button"
              onClick={handleOpenWebsite}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0055FF] hover:bg-[#0044CC] px-3 py-1.5 text-xs font-bold text-white shadow-sm transition cursor-pointer"
              title={t("View on Official Website", "View on Official Website")}
            >
              <Globe className="size-3.5" />
              <span className="hidden xs:inline">withquickpress.com</span>
              <ExternalLink className="size-3" />
            </button>
          </div>
        </div>

        {/* Mobile Horizontal Policy Switcher */}
        <div className="lg:hidden border-t border-zinc-100 bg-white px-4 py-2 overflow-x-auto no-scrollbar">
          <div className="flex flex-nowrap items-center gap-1.5">
            {legalPolicies.map((p) => {
              const isActive =
                docSlug === p.slug ||
                (docSlug === "terms" && p.slug === "terms-of-service");
              return (
                <Link
                  key={p.slug}
                  to="/legal/$docSlug"
                  params={{ docSlug: p.slug }}
                  className={`shrink-0 whitespace-nowrap rounded-full px-3.5 py-1.5 text-[11.5px] font-bold border transition-colors ${
                    isActive
                      ? "bg-[#0055FF] text-white border-[#0055FF]"
                      : "bg-[#F6F7F9] text-zinc-700 border-zinc-200 hover:bg-zinc-100"
                  }`}
                >
                  {p.label}
                </Link>
              );
            })}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-5xl px-4 py-5 sm:px-6">
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Desktop Sidebar Navigation & Compliance */}
          <aside className="lg:col-span-4 space-y-4 order-2 lg:order-1">
            <div className="hidden lg:block rounded-[20px] border border-zinc-200/90 bg-white p-4">
              <h2 className="text-[11px] font-extrabold uppercase tracking-wider text-zinc-500 mb-3 flex items-center gap-1.5 px-1">
                <FileText className="size-3.5 text-[#0055FF]" />
                <span>{t("Partner Policies & SLAs", "Partner Policies & SLAs")}</span>
              </h2>
              <nav className="space-y-1">
                {legalPolicies.map((p) => {
                  const isActive =
                    docSlug === p.slug ||
                    (docSlug === "terms" && p.slug === "terms-of-service");
                  return (
                    <Link
                      key={p.slug}
                      to="/legal/$docSlug"
                      params={{ docSlug: p.slug }}
                      className={`flex items-center justify-between rounded-xl px-3.5 py-2.5 text-xs font-bold transition ${
                        isActive
                          ? "bg-[#0055FF] text-white shadow-xs"
                          : "text-zinc-600 hover:bg-[#F6F7F9] hover:text-zinc-950"
                      }`}
                    >
                      <span>{p.label}</span>
                      <ChevronRight className={`size-3.5 ${isActive ? "text-white/80" : "text-zinc-400"}`} />
                    </Link>
                  );
                })}
              </nav>
            </div>

            {/* Statutory Desk Box */}
            <div className="rounded-[20px] border border-zinc-200/90 bg-white p-4 space-y-2.5 text-xs">
              <div className="flex items-center gap-2">
                <span className="flex size-7 items-center justify-center rounded-lg bg-[#0055FF]/10 text-[#0055FF]">
                  <ShieldCheck className="size-4" />
                </span>
                <h3 className="font-extrabold text-zinc-950">
                  {t("Statutory Compliance", "Statutory Compliance")}
                </h3>
              </div>
              <p className="text-zinc-600 leading-relaxed">
                {t("Operating Entity:", "Operating Entity:")}{" "}
                <strong className="text-zinc-950">
                  {companyProfile?.legalName ||
                    t("QuickPress Platform", "QuickPress Platform")}
                </strong>
                <br />
                {companyProfile?.cin ? (
                  <>
                    {t("CIN:", "CIN:")} <strong className="text-zinc-950 tabular-nums">{companyProfile.cin}</strong>
                    <br />
                  </>
                ) : null}
                {t("Registered Office:", "Registered Office:")}{" "}
                <strong className="text-zinc-950">
                  {companyProfile?.registeredAddress ||
                    t("Platform Operations Desk", "Platform Operations Desk")}
                </strong>
              </p>
              <div className="pt-2.5 border-t border-zinc-100">
                <a
                  href={`mailto:${companyProfile?.supportEmail || "official.quickpress@gmail.com"}`}
                  className="inline-flex items-center gap-1.5 text-[#0055FF] hover:underline font-bold"
                >
                  <Mail className="size-3.5" />
                  <span>{companyProfile?.supportEmail || "official.quickpress@gmail.com"}</span>
                </a>
              </div>
            </div>
          </aside>

          {/* Document Content Sheet */}
          <article className="lg:col-span-8 order-1 lg:order-2">
            <div className="rounded-[22px] border border-zinc-200/90 bg-white p-5 sm:p-8 shadow-[0_6px_22px_-8px_rgba(15,23,42,0.06)]">
              {loading ? (
                <div className="py-20 text-center text-zinc-400">
                  <div className="inline-block size-6 animate-spin rounded-full border-2 border-[#0055FF] border-t-transparent" />
                  <p className="mt-3 text-xs font-semibold text-zinc-500">
                    {t(
                      "Fetching verified legal document...",
                      "Fetching verified legal document..."
                    )}
                  </p>
                </div>
              ) : error ? (
                <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-center text-rose-800">
                  <p className="font-bold text-sm">
                    {t("Unable to load document", "Unable to load document")}
                  </p>
                  <p className="text-xs text-rose-600 mt-1">{error}</p>
                  <button
                    type="button"
                    onClick={() => window.location.reload()}
                    className="mt-4 rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700 cursor-pointer"
                  >
                    {t("Retry", "Retry")}
                  </button>
                </div>
              ) : doc ? (
                <div className="space-y-5">
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-zinc-100 pb-4">
                    <div>
                      <div className="inline-flex items-center gap-1.5 rounded-full bg-[#0055FF]/10 border border-[#0055FF]/20 px-2.5 py-0.5 text-[11px] font-bold text-[#0055FF] mb-2">
                        <ShieldCheck className="size-3.5" />
                        <span>
                          {t(
                            "Officially Published Policy",
                            "Officially Published Policy"
                          )}
                        </span>
                      </div>
                      <h1 className="text-xl sm:text-2xl font-extrabold text-zinc-950 tracking-tight">
                        {doc.title}
                      </h1>
                    </div>
                    <div className="flex items-center gap-2 text-[11px] text-zinc-500 font-semibold tabular-nums">
                      <span className="font-mono bg-[#F6F7F9] border border-zinc-200 px-2.5 py-0.5 rounded-lg text-zinc-800 font-bold">
                        v{doc.currentVersion || "1.0"}
                      </span>
                      <span>·</span>
                      <span>
                        {t("Effective:", "Effective:")} {doc.effectiveDate}
                      </span>
                    </div>
                  </div>

                  {doc.summary && (
                    <div className="rounded-2xl border border-[#dbe4ff] bg-gradient-to-br from-[#f4f7ff] to-white p-4 text-xs sm:text-sm text-zinc-800 leading-relaxed font-medium">
                      <span className="font-extrabold uppercase tracking-wider text-[#0055FF] text-[10px] block mb-1">
                        {t("Executive Summary", "Executive Summary")}
                      </span>
                      {doc.summary}
                    </div>
                  )}

                  <div className="whitespace-pre-wrap font-sans text-[13.5px] leading-relaxed text-zinc-700 pt-1">
                    {doc.content}
                  </div>
                </div>
              ) : null}
            </div>
          </article>
        </div>
      </main>
    </div>
  );
}

import React, { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  ArrowLeft,
  ArrowRight,
  MapPin,
  Clock,
  Briefcase,
  Search,
  Check,
  Copy,
  CheckCircle2,
  AlertCircle,
  X,
} from "lucide-react";
import { PageType, ModalType } from "@/types";
import { apiUrl } from "@/utils/api";
import { sanitizeWebsiteError } from "@/utils/error-sanitizer";
import { applyHeadSeo } from "@/utils/seo";
import { FormConsentCheckbox } from "@/components/FormConsentCheckbox";

interface OpenRole {
  id: string;
  _id?: string;
  slug?: string;
  title: string;
  department: string;
  location: string;
  workMode?: string;
  type: string;
  openingsCount?: number;
  experience: string;
  qualification?: string;
  salaryRange?: string;
  skills?: string[];
  requirements?: string[];
  responsibilities?: string[];
  benefits?: string[];
  applicationDeadline?: string;
  applyUrl?: string;
  desc: string;
  createdAt?: string;
  updatedAt?: string;
}

const CULTURE_VALUES = [
  {
    number: "01",
    title: "Real Ground Impact",
    desc: "What you build helps families get their weekends back, gives local laundry shops steady digital orders, and helps Captains keep 100% of ride fares.",
  },
  {
    number: "02",
    title: "Fast Ownership, Zero Red Tape",
    desc: "No endless approval chains. We test ideas on real streets in Kasganj, measure real outcomes, and ship improvements every week.",
  },
  {
    number: "03",
    title: "Fair Pay & Growth",
    desc: "Competitive monthly pay, clear role expectations, performance incentives, and complimentary QuickPress laundry credits.",
  },
];

function getJobSlug(role: Partial<OpenRole>): string {
  const base = (role.slug || role.title || role.id || "role").trim().toLowerCase();
  return base.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "role";
}

function mapJobEmploymentType(rawType?: string): string {
  const norm = (rawType || "").trim().toLowerCase();
  if (norm.includes("part")) return "PART_TIME";
  if (norm.includes("contract")) return "CONTRACTOR";
  if (norm.includes("intern")) return "INTERN";
  if (norm.includes("temp")) return "TEMPORARY";
  return "FULL_TIME";
}

export function CareersPage({
  onNavigate,
  initialJobSlug = "",
  onJobSlugChange,
}: {
  onNavigate: (page: PageType) => void;
  onOpenModal?: (type: ModalType) => void;
  initialJobSlug?: string;
  onJobSlugChange?: (slug: string) => void;
}) {
  const [roles, setRoles] = useState<OpenRole[]>([]);
  const [isLoadingRoles, setIsLoadingRoles] = useState<boolean>(true);
  const [rolesLoadError, setRolesLoadError] = useState<boolean>(false);
  const [selectedDept, setSelectedDept] = useState<string>("All");
  const [searchQuery, setSearchQuery] = useState<string>("");

  const [applyingRole, setApplyingRole] = useState<OpenRole | null>(null);
  const [applicantName, setApplicantName] = useState("");
  const [applicantPhone, setApplicantPhone] = useState("");
  const [applicantEmail, setApplicantEmail] = useState("");
  const [portfolioLink, setPortfolioLink] = useState("");
  const [resumeUrl, setResumeUrl] = useState("");
  const [applicantNote, setApplicantNote] = useState("");
  const [isConsultation, setIsConsultation] = useState(true);
  const [hasConsent, setHasConsent] = useState(false);
  const [formError, setFormError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [applicationSuccess, setApplicationSuccess] = useState(false);
  const [applicationTicket, setApplicationTicket] = useState<string | null>(null);
  const [copiedTicket, setCopiedTicket] = useState(false);

  const loadJobs = async () => {
    setIsLoadingRoles(true);
    setRolesLoadError(false);
    try {
      const res = await fetch(apiUrl("/api/public/careers/jobs"));
      if (!res.ok) throw new Error("Failed to load roles");
      const data = await res.json();
      setRoles(Array.isArray(data) ? data : []);
    } catch {
      setRolesLoadError(true);
      setRoles([]);
    } finally {
      setIsLoadingRoles(false);
    }
  };

  useEffect(() => {
    loadJobs();
  }, []);

  // Handle direct deep-link (/careers/<job-slug>) + SEO JSON-LD
  useEffect(() => {
    if (!initialJobSlug || roles.length === 0) return;
    const cleanTarget = initialJobSlug.trim().toLowerCase();
    const matched = roles.find(
      (r) =>
        getJobSlug(r) === cleanTarget ||
        (r.id || "").toLowerCase() === cleanTarget ||
        (r._id || "").toLowerCase() === cleanTarget
    );
    if (!matched) return;

    const jobSlug = getJobSlug(matched);
    const postedDate = (matched.createdAt || matched.updatedAt || new Date().toISOString()).slice(0, 10);
    const validThrough = new Date(Date.parse(postedDate) + 90 * 86400_000).toISOString().slice(0, 10);
    setApplyingRole(matched);
    applyHeadSeo({
      title: `${matched.title} (${matched.location}) — QuickPress Careers`,
      description: `Apply for ${matched.title} (${matched.type}, ${matched.department}) at QuickPress in ${matched.location}. ${matched.desc}`.slice(0, 160),
      canonicalPath: `/careers/${jobSlug}`,
      jsonLd: {
        "@context": "https://schema.org",
        "@type": "JobPosting",
        title: matched.title,
        description: matched.desc,
        datePosted: postedDate,
        validThrough,
        employmentType: mapJobEmploymentType(matched.type),
        directApply: true,
        hiringOrganization: {
          "@type": "Organization",
          name: "QuickPress",
          sameAs: "https://withquickpress.com",
          logo: "https://withquickpress.com/quickpress-logo.png",
        },
        jobLocation: {
          "@type": "Place",
          address: {
            "@type": "PostalAddress",
            addressCountry: "IN",
            addressLocality: matched.location || "Kasganj, Uttar Pradesh",
          },
        },
      },
    });
  }, [initialJobSlug, roles]);

  // Dynamic departments from live jobs + core categories
  const departments = Array.from(
    new Set([
      "All",
      "Engineering",
      "Operations",
      "Growth",
      "Quality & Care",
      ...roles.map((r) => (r.department || "").trim()).filter(Boolean),
    ])
  );

  const filteredRoles = roles.filter((r) => {
    const deptMatch =
      selectedDept === "All" ||
      (r.department || "").toLowerCase() === selectedDept.toLowerCase();
    const q = searchQuery.trim().toLowerCase();
    const searchMatch =
      !q ||
      (r.title || "").toLowerCase().includes(q) ||
      (r.location || "").toLowerCase().includes(q) ||
      (r.desc || "").toLowerCase().includes(q);
    return deptMatch && searchMatch;
  });

  const openRoleModal = (role: OpenRole) => {
    setApplyingRole(role);
    setApplicationSuccess(false);
    setApplicationTicket(null);
    setFormError("");
    if (role.id !== "general-app") {
      onJobSlugChange?.(getJobSlug(role));
    }
  };

  const closeRoleModal = () => {
    setApplyingRole(null);
    setFormError("");
    onJobSlugChange?.("");
  };

  const handleApplySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!applyingRole) return;
    setFormError("");

    const trimmedName = applicantName.trim();
    const cleanedPhone = applicantPhone.replace(/\D/g, "");
    const trimmedEmail = applicantEmail.trim();
    const trimmedResume = resumeUrl.trim();

    if (!trimmedName || cleanedPhone.length < 10) {
      setFormError("Please enter your full name and a valid 10-digit phone number.");
      return;
    }
    if (!trimmedResume) {
      setFormError("Please provide your Resume / CV link (Google Drive, Dropbox, or Notion).");
      return;
    }
    if (!hasConsent) {
      setFormError("Please tick the consent checkbox before submitting your application.");
      return;
    }

    setIsSubmitting(true);
    const payload = {
      applicantName: trimmedName,
      applicantPhone: cleanedPhone,
      applicantEmail: trimmedEmail || undefined,
      roleId: applyingRole.id || applyingRole._id,
      roleTitle: applyingRole.title,
      experience: applyingRole.experience || "Open",
      portfolioLink: portfolioLink.trim() || undefined,
      resumeUrl: trimmedResume,
      applicantNote: applicantNote.trim() || undefined,
      isConsultation,
      consentAccepted: true,
      sourcePage: "careers_page",
      createdAt: new Date().toISOString(),
      status: "received",
    };

    try {
      const res = await fetch(apiUrl("/api/public/careers/apply"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.detail || "Unable to submit job application right now.");
      }
      setApplicationTicket(data?.applicationId || data?.id || "SUBMITTED");
      setApplicationSuccess(true);
    } catch (err) {
      setFormError(
        sanitizeWebsiteError(
          err,
          "Unable to submit application right now. Please check your connection and try again."
        )
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCopyTicket = () => {
    if (!applicationTicket) return;
    navigator.clipboard
      ?.writeText(applicationTicket)
      .then(() => {
        setCopiedTicket(true);
        setTimeout(() => setCopiedTicket(false), 2000);
      })
      .catch(() => {});
  };

  return (
    <div className="pt-5 sm:pt-10 pb-16 sm:pb-20 bg-white text-[#0C0C0C] font-sans overflow-x-clip">
      {/* Subtle inline back navigation */}
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pb-4 flex items-center justify-between">
        <button
          type="button"
          onClick={() => onNavigate("home")}
          className="inline-flex items-center gap-2 text-xs font-semibold text-[#4B5563] hover:text-[#05AC5F] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to QuickPress</span>
        </button>
        <span className="text-[11px] font-semibold text-[#666666]">
          Careers at QuickPress
        </span>
      </div>

      {/* ─── 1. Clean Editorial Hero (No Glow, No Pulsing Badge) ─────────────── */}
      <section className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-12 text-center">
        <div className="space-y-5">
          <span className="text-xs font-bold tracking-[0.2em] uppercase text-[#048A4C] block">
            CAREERS • KASGANJ &amp; REMOTE INDIA
          </span>
          <motion.h1
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
            className="text-4xl sm:text-6xl font-bold tracking-[-0.04em] leading-[1.06] text-[#0C0C0C]"
          >
            Build practical tech for{" "}
            <span className="text-[#05AC5F]">everyday Indian homes.</span>
          </motion.h1>
          <p className="text-base sm:text-lg text-[#4B5563] max-w-2xl mx-auto leading-relaxed">
            Join engineers, city operators, and partner-growth builders organizing neighborhood laundry care across India.
          </p>

          <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
            <a
              href="#openings"
              className="px-6 py-3.5 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] text-white font-bold text-sm inline-flex items-center gap-2 transition-colors cursor-pointer"
            >
              <span>View Open Roles ({roles.length})</span>
              <ArrowRight className="w-4 h-4" />
            </a>
            <button
              type="button"
              onClick={() => onNavigate("who-we-are")}
              className="px-6 py-3.5 rounded-xl bg-white hover:bg-[#F9FAFC] border border-[#DDE5ED] hover:border-[#05AC5F] text-[#0C0C0C] font-bold text-sm transition-colors cursor-pointer"
            >
              See Problems We Solve
            </button>
          </div>
        </div>
      </section>

      {/* ─── 2. Culture Principles (Clean 3-Column Strip) ───────────────────── */}
      <section className="py-14 bg-[#F9FAFC] border-y border-[#DDE5ED]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl mb-8 space-y-2 text-left">
            <span className="text-xs font-bold tracking-[0.2em] uppercase text-[#048A4C] block">
              HOW WE WORK
            </span>
            <h2 className="text-3xl sm:text-4xl font-bold tracking-[-0.03em] text-[#0C0C0C]">
              Why builders enjoy working at QuickPress
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5 text-left">
            {CULTURE_VALUES.map((item) => (
              <div
                key={item.number}
                className="rounded-3xl bg-white border border-[#DDE5ED] p-7 space-y-3"
              >
                <span className="text-xs font-bold tracking-widest text-[#048A4C] block">
                  {item.number}
                </span>
                <h3 className="font-accent text-xl font-bold text-[#0C0C0C]">
                  {item.title}
                </h3>
                <p className="text-sm text-[#4B5563] leading-relaxed">{item.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ─── 3. Live Open Positions Directory ───────────────────────────────── */}
      <section id="openings" className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-14 space-y-8">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-5 pb-6 border-b border-[#DDE5ED] text-left">
          <div className="space-y-1.5">
            <span className="text-xs font-bold tracking-[0.2em] uppercase text-[#048A4C] block">
              OPEN ROLES
            </span>
            <h2 className="text-3xl sm:text-4xl font-bold tracking-[-0.03em] text-[#0C0C0C]">
              Open Positions ({filteredRoles.length})
            </h2>
            <p className="text-sm text-[#4B5563]">
              Live roles synced directly from our hiring desk. Submit your application in under two minutes.
            </p>
          </div>

          <div className="relative w-full lg:w-72">
            <Search className="w-4 h-4 text-[#666666] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search role title or city..."
              className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C] bg-[#F9FAFC] focus:bg-white transition-colors"
            />
          </div>
        </div>

        {/* Department Filter Strip */}
        <div className="flex flex-wrap items-center gap-2 text-left">
          {departments.map((dept) => {
            const active = selectedDept.toLowerCase() === dept.toLowerCase();
            return (
              <button
                key={dept}
                type="button"
                onClick={() => setSelectedDept(dept)}
                className={`px-4 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                  active
                    ? "bg-[#05AC5F] text-white border-[#05AC5F]"
                    : "bg-[#F9FAFC] text-[#333333] border-[#DDE5ED] hover:border-[#05AC5F]"
                }`}
              >
                {dept}
              </button>
            );
          })}
        </div>

        {/* Loading Skeleton */}
        {isLoadingRoles ? (
          <div className="space-y-4">
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className="h-36 rounded-3xl border border-[#DDE5ED] bg-[#F9FAFC] animate-pulse"
              />
            ))}
          </div>
        ) : rolesLoadError ? (
          <div className="rounded-3xl bg-[#FFFDFD] border border-rose-200 p-8 text-center space-y-4">
            <p className="text-sm font-semibold text-rose-700">
              Could not reach the hiring server right now.
            </p>
            <div className="flex flex-wrap justify-center gap-3">
              <button
                type="button"
                onClick={loadJobs}
                className="px-5 py-2.5 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] text-white text-xs font-bold cursor-pointer transition-colors"
              >
                Retry Loading Roles
              </button>
              <button
                type="button"
                onClick={() =>
                  openRoleModal({
                    id: "general-app",
                    title: "General Profile / Future Roles",
                    department: "Operations",
                    location: "Kasganj / Remote India",
                    type: "Full-Time",
                    experience: "Open",
                    desc: "Share your profile for upcoming engineering, operations, or growth openings.",
                    responsibilities: [],
                  })
                }
                className="px-5 py-2.5 rounded-xl bg-white border border-[#DDE5ED] hover:border-[#05AC5F] text-xs font-bold text-[#0C0C0C] cursor-pointer transition-colors"
              >
                Submit General Application
              </button>
            </div>
          </div>
        ) : filteredRoles.length === 0 ? (
          <div className="rounded-3xl bg-[#F9FAFC] border border-[#DDE5ED] p-10 text-center space-y-4">
            <h3 className="text-xl font-bold text-[#0C0C0C]">
              {roles.length === 0 ? "No open roles posted right now" : "No roles match your filter"}
            </h3>
            <p className="text-sm text-[#4B5563] max-w-md mx-auto">
              We review strong engineering, operations, and field growth profiles continuously. Pitch your background directly below.
            </p>
            <div className="flex flex-wrap justify-center gap-3 pt-1">
              {roles.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedDept("All");
                    setSearchQuery("");
                  }}
                  className="px-5 py-2.5 rounded-xl bg-white border border-[#DDE5ED] hover:border-[#05AC5F] text-xs font-bold text-[#0C0C0C] cursor-pointer transition-colors"
                >
                  Clear Filters
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  openRoleModal({
                    id: "general-app",
                    title: "General Profile / Future Opportunities",
                    department: "Operations",
                    location: "Kasganj / Remote India",
                    type: "Full-Time",
                    experience: "Open",
                    desc: "General application for engineering, store operations, or city growth roles.",
                    responsibilities: [],
                  })
                }
                className="px-5 py-3 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer transition-colors"
              >
                <span>Submit General Application</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4 text-left">
            {filteredRoles.map((role) => (
              <div
                key={role.id || role._id || role.title}
                className="rounded-3xl bg-white border border-[#DDE5ED] hover:border-[#05AC5F] p-6 sm:p-7 flex flex-col md:flex-row md:items-center justify-between gap-6 transition-colors"
              >
                <div className="space-y-3 max-w-2xl">
                  <div className="flex flex-wrap items-center gap-2.5 text-xs">
                    <span className="px-3 py-1 rounded-full bg-[#E8F5EE] text-[#048A4C] font-bold">
                      {role.department || "Operations"}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[#666666] font-medium">
                      <MapPin className="w-3.5 h-3.5 text-[#05AC5F]" />
                      {role.location || "Kasganj / Remote"}
                      {role.workMode ? ` (${role.workMode})` : ""}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[#666666] font-medium">
                      <Clock className="w-3.5 h-3.5 text-[#666666]" />
                      {role.type || "Full-Time"}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[#0C0C0C] font-semibold">
                      <Briefcase className="w-3.5 h-3.5 text-[#048A4C]" />
                      {role.experience || "Freshers / Experienced"}
                    </span>
                    {role.salaryRange ? (
                      <span className="px-2.5 py-0.5 rounded-full bg-[#F9FAFC] border border-[#DDE5ED] text-[#0C0C0C] font-semibold">
                        {role.salaryRange}
                      </span>
                    ) : null}
                    {role.openingsCount && role.openingsCount > 1 ? (
                      <span className="px-2.5 py-0.5 rounded-full bg-[#F9FAFC] border border-[#DDE5ED] text-[#4B5563] font-semibold">
                        {role.openingsCount} Openings
                      </span>
                    ) : null}
                  </div>

                  <h3 className="font-accent text-xl sm:text-2xl font-bold text-[#0C0C0C]">
                    {role.title}
                  </h3>

                  <p className="text-sm text-[#4B5563] leading-relaxed">{role.desc}</p>

                  {Array.isArray(role.skills) && role.skills.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {role.skills.map((skill) => (
                        <span
                          key={skill}
                          className="px-2.5 py-0.5 rounded-md bg-[#F9FAFC] border border-[#DDE5ED] text-[11px] font-semibold text-[#333333]"
                        >
                          {skill}
                        </span>
                      ))}
                    </div>
                  )}

                  {Array.isArray(role.requirements) && role.requirements.length > 0 && (
                    <div className="space-y-1 pt-1">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-[#666666]">
                        Key Requirements {role.qualification ? `· ${role.qualification}` : ""}
                      </div>
                      <ul className="space-y-1">
                        {role.requirements.slice(0, 4).map((req) => (
                          <li key={req} className="flex items-start gap-2 text-xs text-[#333333]">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#048A4C] mt-1.5 shrink-0" />
                            <span>{req}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {Array.isArray(role.responsibilities) && role.responsibilities.length > 0 && (
                    <div className="space-y-1 pt-1">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-[#666666]">
                        Responsibilities
                      </div>
                      <ul className="space-y-1">
                        {role.responsibilities.slice(0, 3).map((resp) => (
                          <li key={resp} className="flex items-start gap-2 text-xs text-[#333333]">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#05AC5F] mt-1.5 shrink-0" />
                            <span>{resp}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>

                <div className="shrink-0 flex flex-col gap-2">
                  {role.applyUrl ? (
                    <a
                      href={role.applyUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full md:w-auto px-6 py-3 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] text-white font-bold text-xs inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      <span>Apply Externally</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </a>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => openRoleModal(role)}
                    className={`w-full md:w-auto px-6 py-3 rounded-xl font-bold text-xs inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                      role.applyUrl
                        ? "bg-white border border-[#DDE5ED] hover:border-[#05AC5F] text-[#0C0C0C]"
                        : "bg-[#05AC5F] hover:bg-[#048A4C] text-white"
                    }`}
                  >
                    <span>{role.applyUrl ? "Quick Apply Here" : "Apply Now"}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* ─── 4. Clean Job Application Modal ─────────────────────────────────── */}
      <AnimatePresence>
        {applyingRole && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto"
          >
            <motion.div
              initial={{ opacity: 0, y: 14, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10 }}
              transition={{ duration: 0.2 }}
              className="bg-white rounded-3xl max-w-xl w-full p-6 sm:p-8 border border-[#DDE5ED] shadow-xl relative space-y-6 my-8 text-left"
            >
              <div className="flex items-start justify-between gap-4 pb-4 border-b border-[#DDE5ED]">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#048A4C] block">
                    Role Application
                  </span>
                  <h3 className="text-xl font-bold text-[#0C0C0C] mt-0.5">{applyingRole.title}</h3>
                  <span className="text-xs text-[#666666] inline-flex flex-wrap items-center gap-2 mt-1">
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-[#05AC5F]" />
                      <span>{applyingRole.location}{applyingRole.workMode ? ` (${applyingRole.workMode})` : ""}</span>
                    </span>
                    {applyingRole.salaryRange ? <span>· {applyingRole.salaryRange}</span> : null}
                    {applyingRole.qualification ? <span>· {applyingRole.qualification}</span> : null}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={closeRoleModal}
                  aria-label="Close application modal"
                  className="w-8 h-8 rounded-full bg-[#F9FAFC] border border-[#DDE5ED] hover:border-[#0C0C0C] flex items-center justify-center text-[#0C0C0C] transition-colors cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {applicationSuccess ? (
                <div className="text-center py-6 space-y-5">
                  <div className="w-12 h-12 rounded-2xl bg-[#05AC5F] text-white flex items-center justify-center mx-auto">
                    <Check className="w-6 h-6" />
                  </div>
                  <div className="space-y-1.5">
                    <h4 className="text-2xl font-bold text-[#0C0C0C]">Application Received</h4>
                    <p className="text-sm text-[#4B5563] max-w-md mx-auto">
                      Thank you, <strong>{applicantName}</strong>. Our hiring team will review your resume and contact <strong>{applicantPhone}</strong> within 48 hours.
                    </p>
                  </div>

                  {applicationTicket && (
                    <button
                      type="button"
                      onClick={handleCopyTicket}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#F9FAFC] border border-[#DDE5ED] hover:border-[#05AC5F] text-sm font-bold text-[#0C0C0C] cursor-pointer transition-colors"
                    >
                      <span>Application ID: {applicationTicket}</span>
                      {copiedTicket ? (
                        <CheckCircle2 className="w-4 h-4 text-[#05AC5F]" />
                      ) : (
                        <Copy className="w-4 h-4 text-[#666666]" />
                      )}
                    </button>
                  )}

                  <div>
                    <button
                      type="button"
                      onClick={closeRoleModal}
                      className="px-6 py-3 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] text-white font-bold text-xs cursor-pointer transition-colors"
                    >
                      Done
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleApplySubmit} noValidate className="space-y-4">
                  {formError && (
                    <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-xs font-semibold text-rose-700 flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span>{formError}</span>
                    </div>
                  )}

                  <div>
                    <label htmlFor="career-name" className="text-xs font-bold text-[#333333] block mb-1.5">
                      Full Name *
                    </label>
                    <input
                      id="career-name"
                      type="text"
                      required
                      value={applicantName}
                      onChange={(e) => setApplicantName(e.target.value)}
                      placeholder="e.g. Vikas Sharma"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C] bg-white transition-colors"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label htmlFor="career-phone" className="text-xs font-bold text-[#333333] block mb-1.5">
                        Phone Number *
                      </label>
                      <input
                        id="career-phone"
                        type="tel"
                        required
                        value={applicantPhone}
                        onChange={(e) => setApplicantPhone(e.target.value)}
                        placeholder="98765 43210"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C] bg-white transition-colors"
                      />
                    </div>
                    <div>
                      <label htmlFor="career-email" className="text-xs font-bold text-[#333333] block mb-1.5">
                        Email Address
                      </label>
                      <input
                        id="career-email"
                        type="email"
                        value={applicantEmail}
                        onChange={(e) => setApplicantEmail(e.target.value)}
                        placeholder="name@example.com"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C] bg-white transition-colors"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="career-resume" className="text-xs font-bold text-[#333333] block mb-1.5">
                      Resume / CV Link (Google Drive, Dropbox, or Notion) *
                    </label>
                    <input
                      id="career-resume"
                      type="url"
                      required
                      value={resumeUrl}
                      onChange={(e) => setResumeUrl(e.target.value)}
                      placeholder="https://drive.google.com/file/d/..."
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C] bg-white transition-colors"
                    />
                  </div>

                  <div>
                    <label htmlFor="career-portfolio" className="text-xs font-bold text-[#333333] block mb-1.5">
                      GitHub / LinkedIn / Portfolio (Optional)
                    </label>
                    <input
                      id="career-portfolio"
                      type="url"
                      value={portfolioLink}
                      onChange={(e) => setPortfolioLink(e.target.value)}
                      placeholder="https://linkedin.com/in/..."
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C] bg-white transition-colors"
                    />
                  </div>

                  <div>
                    <label htmlFor="career-note" className="text-xs font-bold text-[#333333] block mb-1.5">
                      Why do you want to join QuickPress?
                    </label>
                    <textarea
                      id="career-note"
                      rows={3}
                      value={applicantNote}
                      onChange={(e) => setApplicantNote(e.target.value)}
                      placeholder="Share relevant projects, field operations experience, or what you'd like to build..."
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C] bg-white transition-colors"
                    />
                  </div>

                  <label className="flex items-center gap-2.5 cursor-pointer select-none p-3 rounded-xl border border-[#DDE5ED] bg-[#F9FAFC] hover:border-[#05AC5F] transition-colors">
                    <input
                      type="checkbox"
                      checked={isConsultation}
                      onChange={(e) => setIsConsultation(e.target.checked)}
                      className="w-4 h-4 rounded border-[#DDE5ED] accent-[#05AC5F]"
                    />
                    <span className="text-xs font-semibold text-[#0C0C0C]">
                      Open to a short introductory call before formal interviews
                    </span>
                  </label>

                  <FormConsentCheckbox
                    id="career-consent"
                    checked={hasConsent}
                    onChange={setHasConsent}
                    hasError={Boolean(formError && !hasConsent)}
                    label="I agree to QuickPress Terms & Privacy Policy and give consent for QuickPress hiring review."
                  />

                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="w-full py-3.5 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] disabled:opacity-60 text-white font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <span>{isSubmitting ? "Submitting Application..." : "Submit Application"}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </form>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

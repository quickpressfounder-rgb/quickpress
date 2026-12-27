import { useEffect, useMemo, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowRight,
  Briefcase,
  CheckCircle2,
  Clock,
  ExternalLink,
  Globe,
  IndianRupee,
  MapPin,
  Plus,
  Save,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/ui/select";
import { Textarea } from "@/shared/ui/textarea";
import { AdminShell } from "../components/AdminShell";
import { PageHeaderBar, PanelCard } from "../components/layout/PagePrimitives";
import {
  createAdminCareerJob,
  fetchAdminCareerJobs,
  updateAdminCareerJob,
  type AdminCareerJob,
} from "../api/promotions";
import { adminHead } from "../lib/head";
import { requireAdminSession } from "../lib/require-admin-session";

export const Route = createFileRoute("/promotions/job/$jobId")({
  beforeLoad: requireAdminSession,
  ssr: false,
  head: ({ params }) =>
    adminHead(
      params.jobId === "new" ? "Post Job Opening" : "Edit Job Opening",
      "Create and publish detailed Careers roles with skills, requirements, salary and deadlines"
    ),
  component: PromotionsJobStudioPage,
});

const DEPARTMENTS = [
  "Engineering",
  "Operations",
  "Growth",
  "Quality & Care",
  "Fleet & Logistics",
  "Customer Support",
  "Finance & Legal",
];

function slugifyJob(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function splitLines(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

function PromotionsJobStudioPage() {
  const { jobId } = Route.useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const isNew = jobId === "new";

  const { data: allJobs = [], isLoading } = useQuery<AdminCareerJob[]>({
    queryKey: ["admin-promotions-jobs"],
    queryFn: fetchAdminCareerJobs,
    staleTime: 10_000,
  });

  const existingJob = useMemo(() => {
    if (isNew) return null;
    return (
      allJobs.find(
        (j) => j.id === jobId || j._id === jobId || j.slug === jobId
      ) ?? null
    );
  }, [allJobs, isNew, jobId]);

  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [department, setDepartment] = useState("Operations");
  const [location, setLocation] = useState("Kasganj, Uttar Pradesh");
  const [workMode, setWorkMode] = useState("On-site");
  const [type, setType] = useState("Full-Time");
  const [openingsCount, setOpeningsCount] = useState<number>(1);
  const [experience, setExperience] = useState("1–3 Years");
  const [qualification, setQualification] = useState("Graduate / Equivalent");
  const [salaryRange, setSalaryRange] = useState("");
  const [salaryMin, setSalaryMin] = useState("");
  const [salaryMax, setSalaryMax] = useState("");
  const [applicationDeadline, setApplicationDeadline] = useState("");
  const [applyUrl, setApplyUrl] = useState("");
  const [hiringManager, setHiringManager] = useState("QuickPress People Ops");
  const [skills, setSkills] = useState<string[]>([]);
  const [skillDraft, setSkillDraft] = useState("");
  const [desc, setDesc] = useState("");
  const [requirementsText, setRequirementsText] = useState("");
  const [responsibilitiesText, setResponsibilitiesText] = useState("");
  const [benefitsText, setBenefitsText] = useState("");
  const [priority, setPriority] = useState<number>(1);
  const [isActive, setIsActive] = useState<boolean>(true);
  const [saving, setSaving] = useState(false);
  const [hydratedId, setHydratedId] = useState<string>("");

  useEffect(() => {
    if (isNew) {
      if (hydratedId !== "new") {
        setPriority(allJobs.length + 1);
        setHydratedId("new");
      }
      return;
    }
    if (!existingJob) return;
    const key = existingJob._id || existingJob.id;
    if (hydratedId === key) return;
    setTitle(existingJob.title || "");
    setSlug(existingJob.slug || "");
    setDepartment(existingJob.department || "Operations");
    setLocation(existingJob.location || "Kasganj, Uttar Pradesh");
    setWorkMode(existingJob.workMode || "On-site");
    setType(existingJob.type || "Full-Time");
    setOpeningsCount(existingJob.openingsCount ?? 1);
    setExperience(existingJob.experience || "1–3 Years");
    setQualification(existingJob.qualification || "");
    setSalaryRange(existingJob.salaryRange || "");
    setSalaryMin(existingJob.salaryMin != null ? String(existingJob.salaryMin) : "");
    setSalaryMax(existingJob.salaryMax != null ? String(existingJob.salaryMax) : "");
    setApplicationDeadline(existingJob.applicationDeadline || "");
    setApplyUrl(existingJob.applyUrl || "");
    setHiringManager(existingJob.hiringManager || "");
    setSkills(Array.isArray(existingJob.skills) ? existingJob.skills : []);
    setDesc(existingJob.desc || "");
    setRequirementsText((existingJob.requirements || []).join("\n"));
    setResponsibilitiesText((existingJob.responsibilities || []).join("\n"));
    setBenefitsText((existingJob.benefits || []).join("\n"));
    setPriority(existingJob.priority ?? 1);
    setIsActive(existingJob.isActive !== false);
    setHydratedId(key);
  }, [isNew, existingJob, allJobs.length, hydratedId]);

  const addSkillTag = () => {
    const clean = skillDraft.trim();
    if (!clean) return;
    const nextParts = clean
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s && !skills.includes(s));
    if (nextParts.length > 0) {
      setSkills((prev) => [...prev, ...nextParts]);
    }
    setSkillDraft("");
  };

  const handleSave = async () => {
    if (!title.trim()) {
      toast.error("Please enter a Job Role Title.");
      return;
    }
    if (!desc.trim()) {
      toast.error("Please enter a clear Role Description.");
      return;
    }
    setSaving(true);
    try {
      const payload: Omit<AdminCareerJob, "_id" | "id"> = {
        slug: (slug.trim() || slugifyJob(title)).trim(),
        title: title.trim(),
        department,
        location: location.trim() || "Kasganj, Uttar Pradesh",
        workMode,
        type,
        openingsCount: Math.max(1, Number(openingsCount) || 1),
        experience: experience.trim() || "1–3 Years",
        qualification: qualification.trim(),
        salaryRange: salaryRange.trim(),
        salaryMin: salaryMin.trim() ? Number(salaryMin) : null,
        salaryMax: salaryMax.trim() ? Number(salaryMax) : null,
        applicationDeadline: applicationDeadline.trim(),
        applyUrl: applyUrl.trim(),
        hiringManager: hiringManager.trim(),
        skills,
        requirements: splitLines(requirementsText),
        responsibilities: splitLines(responsibilitiesText),
        benefits: splitLines(benefitsText),
        desc: desc.trim(),
        priority: Number(priority) || 1,
        isActive,
      };
      if (isNew || !existingJob) {
        await createAdminCareerJob(payload);
        toast.success("Job opening published to Careers portal.");
      } else {
        await updateAdminCareerJob(existingJob._id || existingJob.id, payload);
        toast.success("Job opening updated.");
      }
      await queryClient.invalidateQueries({ queryKey: ["admin-promotions-jobs"] });
      void navigate({ to: "/promotions" });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save job opening");
    } finally {
      setSaving(false);
    }
  };

  const computedSlug = slugifyJob(slug.trim() || title || "open-role");
  const reqList = splitLines(requirementsText);
  const respList = splitLines(responsibilitiesText);
  const benefitList = splitLines(benefitsText);

  return (
    <AdminShell
      title={isNew ? "Post Job Opening" : `Edit Job · ${title || jobId}`}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void navigate({ to: "/promotions" })}
            className="h-8 border-[#d5d7da] bg-white text-xs font-medium text-[#171717]"
          >
            <ArrowLeft className="size-3.5 mr-1.5" />
            Back to Promotions Hub
          </Button>
          {computedSlug ? (
            <a
              href={`https://withquickpress.com/careers/${computedSlug}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa]"
            >
              <Globe className="size-3.5 text-[#286cf0]" />
              Live Careers Link
              <ExternalLink className="size-3" />
            </a>
          ) : null}
          <Button
            type="button"
            size="sm"
            disabled={saving || isLoading}
            onClick={() => void handleSave()}
            className="h-8 bg-[#286cf0] hover:bg-[#1e58cc] text-white text-xs font-medium"
          >
            <Save className="size-3.5 mr-1.5" />
            {saving ? "Saving..." : isNew ? "Publish Job Opening" : "Save Changes"}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <PageHeaderBar
          eyebrow="Careers & Recruitment Studio"
          title={isNew ? "Publish New Job Opening with Full Requirements" : `Edit Role: ${existingJob?.title || title}`}
          dateLabel={`Google Jobs URL: https://withquickpress.com/careers/${computedSlug}`}
        />

        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* LEFT: Comprehensive Job Specification */}
          <div className="xl:col-span-7 space-y-4">
            <PanelCard title="Role Basics & Classification" icon={<Briefcase className="size-4" />}>
              <div className="space-y-4 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="font-medium text-[#171717] block mb-1">Job Role Title *</label>
                    <Input
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="e.g. City Operations & Fleet Lead"
                      className="h-9 border-[#d5d7da] bg-white text-xs font-medium"
                    />
                  </div>
                  <div>
                    <label className="font-medium text-[#171717] block mb-1">URL Slug</label>
                    <Input
                      value={slug}
                      onChange={(e) => setSlug(e.target.value)}
                      placeholder={computedSlug}
                      className="h-9 border-[#d5d7da] bg-white text-xs font-mono"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="font-medium text-[#171717] block mb-1">Department</label>
                    <Select value={department} onValueChange={setDepartment}>
                      <SelectTrigger className="h-9 border-[#d5d7da] bg-white text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {DEPARTMENTS.map((d) => (
                          <SelectItem key={d} value={d}>
                            {d}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div>
                    <label className="font-medium text-[#171717] block mb-1">Employment Type</label>
                    <Select value={type} onValueChange={setType}>
                      <SelectTrigger className="h-9 border-[#d5d7da] bg-white text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Full-Time">Full-Time</SelectItem>
                        <SelectItem value="Part-Time">Part-Time</SelectItem>
                        <SelectItem value="Contract">Contract</SelectItem>
                        <SelectItem value="Internship">Internship</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div>
                    <label className="font-medium text-[#171717] block mb-1">Work Mode</label>
                    <Select value={workMode} onValueChange={setWorkMode}>
                      <SelectTrigger className="h-9 border-[#d5d7da] bg-white text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="On-site">On-site</SelectItem>
                        <SelectItem value="Hybrid">Hybrid</SelectItem>
                        <SelectItem value="Remote">Remote</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div>
                    <label className="font-medium text-[#171717] block mb-1">Openings Count</label>
                    <Input
                      type="number"
                      min={1}
                      value={openingsCount}
                      onChange={(e) => setOpeningsCount(Math.max(1, Number(e.target.value || 1)))}
                      className="h-9 border-[#d5d7da] bg-white text-xs"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="font-medium text-[#171717] block mb-1">Location / City</label>
                    <Input
                      value={location}
                      onChange={(e) => setLocation(e.target.value)}
                      placeholder="Kasganj / Noida"
                      className="h-9 border-[#d5d7da] bg-white text-xs"
                    />
                  </div>
                  <div>
                    <label className="font-medium text-[#171717] block mb-1">Experience Required</label>
                    <Input
                      value={experience}
                      onChange={(e) => setExperience(e.target.value)}
                      placeholder="1–3 Years / Freshers"
                      className="h-9 border-[#d5d7da] bg-white text-xs"
                    />
                  </div>
                  <div>
                    <label className="font-medium text-[#171717] block mb-1">Education / Qualification</label>
                    <Input
                      value={qualification}
                      onChange={(e) => setQualification(e.target.value)}
                      placeholder="B.Tech / Graduate / Diploma"
                      className="h-9 border-[#d5d7da] bg-white text-xs"
                    />
                  </div>
                </div>
              </div>
            </PanelCard>

            {/* Compensation, Deadline & Application Flow */}
            <PanelCard title="Compensation, Schedule & Apply Routing" icon={<IndianRupee className="size-4" />}>
              <div className="space-y-4 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="font-medium text-[#171717] block mb-1">Salary / CTC Label</label>
                    <Input
                      value={salaryRange}
                      onChange={(e) => setSalaryRange(e.target.value)}
                      placeholder="₹25,000 – ₹40,000 / mo"
                      className="h-9 border-[#d5d7da] bg-white text-xs"
                    />
                  </div>
                  <div>
                    <label className="font-medium text-[#171717] block mb-1">Min Annual (₹ Schema)</label>
                    <Input
                      type="number"
                      value={salaryMin}
                      onChange={(e) => setSalaryMin(e.target.value)}
                      placeholder="300000"
                      className="h-9 border-[#d5d7da] bg-white text-xs"
                    />
                  </div>
                  <div>
                    <label className="font-medium text-[#171717] block mb-1">Max Annual (₹ Schema)</label>
                    <Input
                      type="number"
                      value={salaryMax}
                      onChange={(e) => setSalaryMax(e.target.value)}
                      placeholder="500000"
                      className="h-9 border-[#d5d7da] bg-white text-xs"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="font-medium text-[#171717] block mb-1">Application Deadline</label>
                    <Input
                      type="date"
                      value={applicationDeadline}
                      onChange={(e) => setApplicationDeadline(e.target.value)}
                      className="h-9 border-[#d5d7da] bg-white text-xs"
                    />
                  </div>
                  <div>
                    <label className="font-medium text-[#171717] block mb-1">Hiring Lead / Owner</label>
                    <Input
                      value={hiringManager}
                      onChange={(e) => setHiringManager(e.target.value)}
                      placeholder="QuickPress People Ops"
                      className="h-9 border-[#d5d7da] bg-white text-xs"
                    />
                  </div>
                  <div>
                    <label className="font-medium text-[#171717] block mb-1">Custom Apply Link (Optional)</label>
                    <Input
                      value={applyUrl}
                      onChange={(e) => setApplyUrl(e.target.value)}
                      placeholder="Leave blank for website form"
                      className="h-9 border-[#d5d7da] bg-white text-xs font-mono"
                    />
                  </div>
                </div>
              </div>
            </PanelCard>

            {/* Full Requirements, Skills, Responsibilities & Benefits */}
            <PanelCard title="Skills, Full Requirements & Responsibilities">
              <div className="space-y-4 text-xs">
                {/* Skills Tag Input */}
                <div className="space-y-2">
                  <label className="font-medium text-[#171717] block">Required Skills (Tags)</label>
                  <div className="flex flex-wrap items-center gap-2">
                    <Input
                      value={skillDraft}
                      onChange={(e) => setSkillDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          addSkillTag();
                        }
                      }}
                      placeholder="Type skill and press Enter (e.g. React 19, Fleet Dispatch, Hindi/English)"
                      className="h-8 flex-1 min-w-[240px] border-[#d5d7da] bg-white text-xs"
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={addSkillTag}
                      className="h-8 border-[#d5d7da] bg-white text-xs"
                    >
                      <Plus className="size-3.5 mr-1" />
                      Add Skill
                    </Button>
                  </div>
                  {skills.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {skills.map((skill) => (
                        <span
                          key={skill}
                          className="inline-flex items-center gap-1 rounded-md border border-[#e5e5e5] bg-[#fafafa] px-2.5 py-1 text-xs font-medium text-[#171717]"
                        >
                          {skill}
                          <button
                            type="button"
                            onClick={() => setSkills((prev) => prev.filter((s) => s !== skill))}
                            className="text-[#717680] hover:text-[#eb4137] cursor-pointer"
                          >
                            <X className="size-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  ) : null}
                </div>

                <div>
                  <label className="font-medium text-[#171717] block mb-1">Role Summary / Scope *</label>
                  <Textarea
                    rows={4}
                    value={desc}
                    onChange={(e) => setDesc(e.target.value)}
                    placeholder="Detailed explanation of the mission, team structure, and day-to-day expectations..."
                    className="border-[#d5d7da] bg-white text-xs leading-relaxed"
                  />
                </div>

                <div>
                  <label className="font-medium text-[#171717] block mb-1">
                    Eligibility &amp; Must-Have Requirements (One requirement per line)
                  </label>
                  <Textarea
                    rows={5}
                    value={requirementsText}
                    onChange={(e) => setRequirementsText(e.target.value)}
                    placeholder={"2+ years managing hyperlocal delivery captains or store operations\nTwo-wheeler driving license and strong Kasganj geography knowledge\nComfortable working with Android operations dashboards and Excel/Sheets"}
                    className="border-[#d5d7da] bg-white text-xs leading-relaxed"
                  />
                </div>

                <div>
                  <label className="font-medium text-[#171717] block mb-1">
                    Key Responsibilities (One responsibility per line)
                  </label>
                  <Textarea
                    rows={5}
                    value={responsibilitiesText}
                    onChange={(e) => setResponsibilitiesText(e.target.value)}
                    placeholder={"Achieve 15-minute pickup SLA across assigned pincodes\nOnboard and audit new laundromat partner hubs\nCoordinate shift rosters and daily cash settlement closures"}
                    className="border-[#d5d7da] bg-white text-xs leading-relaxed"
                  />
                </div>

                <div>
                  <label className="font-medium text-[#171717] block mb-1">
                    Perks &amp; Benefits (One item per line)
                  </label>
                  <Textarea
                    rows={3}
                    value={benefitsText}
                    onChange={(e) => setBenefitsText(e.target.value)}
                    placeholder={"Monthly performance incentives\nFuel & phone allowance\nComplimentary QuickPress laundry credits"}
                    className="border-[#d5d7da] bg-white text-xs leading-relaxed"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3 items-center">
                  <label className="flex items-center gap-2 font-medium text-[#171717] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isActive}
                      onChange={(e) => setIsActive(e.target.checked)}
                      className="size-4 accent-[#286cf0]"
                    />
                    <span>Active Hiring (Live on withquickpress.com/careers)</span>
                  </label>
                  <div className="flex items-center justify-end gap-2">
                    <span className="text-[#717680]">Display Priority:</span>
                    <Input
                      type="number"
                      min={1}
                      value={priority}
                      onChange={(e) => setPriority(Number(e.target.value || 1))}
                      className="h-8 w-20 border-[#d5d7da] bg-white text-xs"
                    />
                  </div>
                </div>
              </div>
            </PanelCard>
          </div>

          {/* RIGHT: Sticky Careers Portal Live Role Card Preview */}
          <div className="xl:col-span-5 xl:sticky xl:top-20 space-y-4">
            <PanelCard title="Live Careers Portal Preview">
              <div className="rounded-2xl border border-[#DDE5ED] bg-white p-5 sm:p-6 space-y-4">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="rounded-full bg-[#E8F5EE] px-3 py-1 font-bold text-[#048A4C]">
                    {department}
                  </span>
                  <span className="inline-flex items-center gap-1 text-[#666666]">
                    <MapPin className="size-3.5 text-[#05AC5F]" />
                    {location || "Kasganj"} ({workMode})
                  </span>
                  <span className="inline-flex items-center gap-1 text-[#666666]">
                    <Clock className="size-3.5" />
                    {type}
                  </span>
                  {salaryRange ? (
                    <span className="rounded-full border border-[#DDE5ED] bg-[#F9FAFC] px-2.5 py-0.5 font-semibold text-[#0C0C0C]">
                      {salaryRange}
                    </span>
                  ) : null}
                  {openingsCount > 1 ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-[#DDE5ED] bg-[#F9FAFC] px-2.5 py-0.5 text-[#4B5563]">
                      <Users className="size-3" />
                      {openingsCount} openings
                    </span>
                  ) : null}
                </div>

                <div>
                  <h2 className="text-xl font-bold text-[#0C0C0C]">
                    {title || "Job Role Title Appears Here"}
                  </h2>
                  <p className="text-xs text-[#717680] mt-1">
                    Experience: {experience || "Open"}
                    {qualification ? ` · Qualification: ${qualification}` : ""}
                    {applicationDeadline ? ` · Apply by ${applicationDeadline}` : ""}
                  </p>
                </div>

                <p className="text-sm text-[#4B5563] leading-relaxed">
                  {desc || "Role summary and expectations will appear clearly here."}
                </p>

                {skills.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {skills.map((s) => (
                      <span
                        key={s}
                        className="rounded-md border border-[#DDE5ED] bg-[#F9FAFC] px-2.5 py-0.5 text-[11px] font-semibold text-[#333333]"
                      >
                        {s}
                      </span>
                    ))}
                  </div>
                ) : null}

                {reqList.length > 0 ? (
                  <div className="space-y-1.5 pt-2 border-t border-[#DDE5ED]">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-[#666666]">
                      Requirements &amp; Eligibility
                    </div>
                    <ul className="space-y-1 text-xs text-[#333333]">
                      {reqList.map((r, i) => (
                        <li key={i} className="flex items-start gap-2">
                          <CheckCircle2 className="size-3.5 text-[#048A4C] mt-0.5 shrink-0" />
                          <span>{r}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {respList.length > 0 ? (
                  <div className="space-y-1.5 pt-2 border-t border-[#DDE5ED]">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-[#666666]">
                      Key Responsibilities
                    </div>
                    <ul className="space-y-1 text-xs text-[#333333]">
                      {respList.map((r, i) => (
                        <li key={i} className="flex items-start gap-2">
                          <span className="size-1.5 rounded-full bg-[#05AC5F] mt-1.5 shrink-0" />
                          <span>{r}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {benefitList.length > 0 ? (
                  <div className="space-y-1.5 pt-2 border-t border-[#DDE5ED]">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-[#666666]">
                      Perks &amp; Benefits
                    </div>
                    <ul className="space-y-1 text-xs text-[#333333]">
                      {benefitList.map((b, i) => (
                        <li key={i} className="flex items-start gap-2">
                          <span className="size-1.5 rounded-full bg-[#286cf0] mt-1.5 shrink-0" />
                          <span>{b}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                <div className="pt-2">
                  <div className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#05AC5F] px-5 py-2.5 text-xs font-bold text-white">
                    <span>{applyUrl ? "Apply Externally" : "Apply Now"}</span>
                    <ArrowRight className="size-3.5" />
                  </div>
                </div>
              </div>
            </PanelCard>
          </div>
        </div>
      </div>
    </AdminShell>
  );
}


import { useEffect, useMemo, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BookOpen,
  Briefcase,
  ChevronLeft,
  ChevronRight,
  Edit3,
  ExternalLink,
  Film,
  Gift,
  Globe,
  Layers,
  LayoutGrid,
  Link2,
  MapPin,
  Megaphone,
  Plus,
  RefreshCw,
  Table as TableIcon,
  Trash2,
  Users,
  Video,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/shared/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/dialog";
import { Input } from "@/shared/ui/input";
import { Textarea } from "@/shared/ui/textarea";
import { AdminShell } from "../components/AdminShell";
import { StatusPill } from "../components/AdminUI";
import {
  PageHeaderBar,
  PanelCard,
  TappableKpiTile,
} from "../components/layout/PagePrimitives";
import {
  DEFAULT_PROMOTIONS_FILTERS,
  PromotionsFilterToolbar,
  type PromotionsFilterState,
} from "../components/promotions/PromotionsFilterToolbar";
import {
  BannerEditorDialog,
  StoryEditorDialog,
  StoryVisualIcon,
} from "../components/promotions/StoryBannerEditorDialog";
import { AnimatedCounter } from "../components/ui/AnimatedCounter";
import {
  createAdminBanner,
  createAdminStory,
  deleteAdminBanner,
  deleteAdminBlog,
  deleteAdminCareerJob,
  deleteAdminStory,
  fetchAdminBanners,
  fetchAdminBlogs,
  fetchAdminCareerJobs,
  fetchAdminSeoPages,
  fetchAdminStories,
  updateAdminBanner,
  updateAdminBlog,
  updateAdminCareerJob,
  updateAdminSeoPage,
  updateAdminStory,
  type AdminBanner,
  type AdminBlog,
  type AdminCareerJob,
  type AdminSeoPage,
  type AdminStory,
} from "../api/promotions";
import { adminHead } from "../lib/head";
import { requireAdminSession } from "../lib/require-admin-session";

type HubTab = "blogs" | "stories" | "banners" | "careers" | "seo";

export const Route = createFileRoute("/promotions/")({
  beforeLoad: requireAdminSession,
  ssr: false,
  head: () =>
    adminHead(
      "Promotions, Stories & Hiring Hub",
      "Publish stories with cropped thumbnails, manage app banners, job openings, and search metadata."
    ),
  component: PromotionsHubPage,
});

function slugifyFallback(raw?: string): string {
  return (
    String(raw || "role")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "role"
  );
}

function PromotionsHubPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [activeTab, setActiveTab] = useState<HubTab>("blogs");
  const [viewMode, setViewMode] = useState<"cards" | "table">("cards");
  const [filters, setFilters] = useState<PromotionsFilterState>(
    DEFAULT_PROMOTIONS_FILTERS
  );
  const [slideIndex, setSlideIndex] = useState(0);

  // Story & Banner Editor Dialog State
  const [storyDialogOpen, setStoryDialogOpen] = useState(false);
  const [editingStory, setEditingStory] = useState<Partial<AdminStory> | null>(null);
  const [bannerDialogOpen, setBannerDialogOpen] = useState(false);
  const [editingBanner, setEditingBanner] = useState<Partial<AdminBanner> | null>(null);

  // SEO Edit Dialog State
  const [seoDialogOpen, setSeoDialogOpen] = useState(false);
  const [editingSeo, setEditingSeo] = useState<AdminSeoPage | null>(null);
  const [savingSeo, setSavingSeo] = useState(false);

  const storiesQ = useQuery({
    queryKey: ["admin-promotions-stories"],
    queryFn: fetchAdminStories,
    staleTime: 15_000,
  });
  const bannersQ = useQuery({
    queryKey: ["admin-promotions-banners"],
    queryFn: fetchAdminBanners,
    staleTime: 15_000,
  });
  const blogsQ = useQuery({
    queryKey: ["admin-promotions-blogs"],
    queryFn: fetchAdminBlogs,
    staleTime: 15_000,
  });
  const jobsQ = useQuery({
    queryKey: ["admin-promotions-jobs"],
    queryFn: fetchAdminCareerJobs,
    staleTime: 15_000,
  });
  const seoQ = useQuery({
    queryKey: ["admin-promotions-seo"],
    queryFn: fetchAdminSeoPages,
    staleTime: 30_000,
  });

  const stories = storiesQ.data ?? [];
  const banners = bannersQ.data ?? [];
  const blogs = blogsQ.data ?? [];
  const careerJobs = jobsQ.data ?? [];
  const seoPages = seoQ.data ?? [];

  const isLoading =
    storiesQ.isLoading ||
    bannersQ.isLoading ||
    blogsQ.isLoading ||
    jobsQ.isLoading;
  const isFetching =
    storiesQ.isFetching ||
    bannersQ.isFetching ||
    blogsQ.isFetching ||
    jobsQ.isFetching ||
    seoQ.isFetching;

  const refreshAll = async (notify = false) => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["admin-promotions-stories"] }),
      queryClient.invalidateQueries({ queryKey: ["admin-promotions-banners"] }),
      queryClient.invalidateQueries({ queryKey: ["admin-promotions-blogs"] }),
      queryClient.invalidateQueries({ queryKey: ["admin-promotions-jobs"] }),
      queryClient.invalidateQueries({ queryKey: ["admin-promotions-seo"] }),
    ]);
    if (notify) toast.success("Synced stories, banners, blogs, jobs & SEO.");
  };

  useEffect(() => {
    setFilters((prev) => ({ ...prev, segment: "all" }));
  }, [activeTab]);

  // Combined Hero Slider Slides (Slider Blogs + Active Banners)
  const heroSlides = useMemo(() => {
    const items: Array<{
      id: string;
      type: "Post" | "Banner";
      title: string;
      badge: string;
      desc: string;
      image?: string;
      blog?: AdminBlog;
      banner?: AdminBanner;
    }> = [];
    blogs
      .filter((b) => b.isSlider && b.isActive)
      .forEach((b) => {
        items.push({
          id: b._id || b.id,
          type: "Post",
          title: b.title,
          badge: b.category || "Article",
          desc: b.excerpt || b.content.slice(0, 140),
          ...(b.coverImage ? { image: b.coverImage } : {}),
          blog: b,
        });
      });
    banners
      .filter((b) => b.isActive)
      .forEach((b) => {
        items.push({
          id: b._id || b.id,
          type: "Banner",
          title: b.title,
          badge: b.badge || "Offer",
          desc: b.subtitle,
          ...(b.imageUrl ? { image: b.imageUrl } : {}),
          banner: b,
        });
      });
    return items;
  }, [blogs, banners]);

  const activeSlide =
    heroSlides.length > 0 ? heroSlides[slideIndex % heroSlides.length] : null;

  // Segment Options for active tab
  const { segmentLabel, segmentOptions } = useMemo(() => {
    if (activeTab === "blogs") {
      return {
        segmentLabel: "All Categories",
        segmentOptions: Array.from(
          new Set(blogs.map((b) => b.category).filter(Boolean))
        ),
      };
    }
    if (activeTab === "stories") {
      return {
        segmentLabel: "All Audiences",
        segmentOptions: Array.from(
          new Set(stories.map((s) => s.audience).filter(Boolean))
        ),
      };
    }
    if (activeTab === "banners") {
      return {
        segmentLabel: "All Placements",
        segmentOptions: Array.from(
          new Set(banners.map((b) => b.audience).filter(Boolean))
        ),
      };
    }
    if (activeTab === "careers") {
      return {
        segmentLabel: "All Departments",
        segmentOptions: Array.from(
          new Set(careerJobs.map((j) => j.department).filter(Boolean))
        ),
      };
    }
    return { segmentLabel: "All Schemas", segmentOptions: [] as string[] };
  }, [activeTab, blogs, stories, banners, careerJobs]);

  const matchesSearchAndStatus = (
    textParts: Array<string | undefined>,
    isActive: boolean,
    segmentVal?: string
  ) => {
    const q = filters.q.trim().toLowerCase();
    if (q && !textParts.some((p) => String(p || "").toLowerCase().includes(q))) {
      return false;
    }
    if (filters.status === "active" && !isActive) return false;
    if (filters.status === "inactive" && isActive) return false;
    if (
      filters.segment !== "all" &&
      segmentVal &&
      segmentVal.toLowerCase() !== filters.segment.toLowerCase()
    ) {
      return false;
    }
    return true;
  };

  const filteredBlogs = useMemo(
    () =>
      blogs.filter((b) =>
        matchesSearchAndStatus(
          [b.title, b.category, b.slug, b.excerpt, b.author],
          b.isActive !== false,
          b.category
        )
      ),
    [blogs, filters]
  );

  const filteredStories = useMemo(
    () =>
      stories.filter((s) =>
        matchesSearchAndStatus(
          [s.title, s.tagline, s.badge, s.audience, s.ctaAction],
          s.isActive !== false,
          s.audience
        )
      ),
    [stories, filters]
  );

  const filteredBanners = useMemo(
    () =>
      banners.filter((b) =>
        matchesSearchAndStatus(
          [b.title, b.subtitle, b.sponsorName, b.audience, b.ctaLink],
          b.isActive !== false,
          b.audience
        )
      ),
    [banners, filters]
  );

  const filteredJobs = useMemo(
    () =>
      careerJobs.filter((j) =>
        matchesSearchAndStatus(
          [
            j.title,
            j.department,
            j.location,
            j.workMode,
            j.experience,
            ...(j.skills || []),
          ],
          j.isActive !== false,
          j.department
        )
      ),
    [careerJobs, filters]
  );

  const filteredSeoPages = useMemo(
    () =>
      seoPages.filter((p) =>
        matchesSearchAndStatus(
          [p.navLabel, p.slug, p.seoTitle, p.metaDescription, p.focusKeywords],
          true
        )
      ),
    [seoPages, filters]
  );

  const totalApplicants = useMemo(
    () => careerJobs.reduce((acc, j) => acc + Number(j.applicantsCount || 0), 0),
    [careerJobs]
  );

  // Actions
  const handleSaveStory = async (draft: Partial<AdminStory>) => {
    try {
      if (draft._id || draft.id) {
        await updateAdminStory(draft._id || draft.id!, draft);
        toast.success("Story updated.");
      } else {
        await createAdminStory(draft as Omit<AdminStory, "_id" | "id">);
        toast.success("New story published.");
      }
      setStoryDialogOpen(false);
      await refreshAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save story");
    }
  };

  const handleSaveBanner = async (draft: Partial<AdminBanner>) => {
    try {
      if (draft._id || draft.id) {
        await updateAdminBanner(draft._id || draft.id!, draft);
        toast.success("Banner updated.");
      } else {
        await createAdminBanner(draft as Omit<AdminBanner, "_id" | "id">);
        toast.success("New banner published.");
      }
      setBannerDialogOpen(false);
      await refreshAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save banner");
    }
  };

  const handleSaveSeoPage = async () => {
    if (!editingSeo) return;
    setSavingSeo(true);
    try {
      await updateAdminSeoPage(editingSeo.slug, editingSeo);
      toast.success(`SEO metadata updated for /${editingSeo.slug}`);
      setSeoDialogOpen(false);
      await refreshAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update SEO page");
    } finally {
      setSavingSeo(false);
    }
  };

  const openNewStory = (googleForm = false) => {
    setEditingStory({
      title: googleForm ? "Captain Operations Survey" : "",
      tagline: "",
      badge: googleForm ? "GOOGLE FORM" : "FEATURED",
      badgeBg: googleForm ? "bg-blue-600" : "bg-emerald-600",
      gradient: "from-blue-600 to-indigo-700",
      icon: googleForm ? "globe" : "megaphone",
      imageUrl: "",
      points: [
        "Takes less than 2 minutes",
        "Direct feedback reviewed by operations team",
      ],
      ctaText: googleForm ? "Open Form" : "Learn More",
      ctaAction: googleForm ? "https://forms.google.com" : "/services",
      actionType: googleForm ? "google_form" : "external_link",
      audience: "riders",
      priority: stories.length + 1,
      isActive: true,
    });
    setStoryDialogOpen(true);
  };

  const openNewBanner = () => {
    setEditingBanner({
      title: "",
      subtitle: "",
      sponsorName: "QuickPress Offer",
      imageUrl: "",
      badge: "Sponsored",
      badgeColor: "#286cf0",
      theme: "blue_mystery",
      rewardAmount: 0,
      ctaText: "Explore",
      ctaLink: "/services",
      actionType: "external_link",
      audience: "order_tracking",
      priority: banners.length + 1,
      isActive: true,
    });
    setBannerDialogOpen(true);
  };

  return (
    <AdminShell
      title="Promotions, Stories & Hiring Hub"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void refreshAll(true)}
            disabled={isFetching}
            className="h-8 border-[#d5d7da] bg-white text-xs font-medium text-[#171717]"
          >
            <RefreshCw className={`size-3.5 mr-1.5 ${isFetching ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              void navigate({ to: "/promotions/job/$jobId", params: { jobId: "new" } })
            }
            className="h-8 border-[#d5d7da] bg-white text-xs font-medium text-[#171717]"
          >
            <Briefcase className="size-3.5 mr-1.5 text-[#286cf0]" />
            Post Job
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={openNewBanner}
            className="h-8 border-[#d5d7da] bg-white text-xs font-medium text-[#171717]"
          >
            <Gift className="size-3.5 mr-1.5 text-[#286cf0]" />
            New Banner
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => openNewStory(false)}
            className="h-8 border-[#d5d7da] bg-white text-xs font-medium text-[#171717]"
          >
            <Film className="size-3.5 mr-1.5 text-[#286cf0]" />
            New Story
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() =>
              void navigate({ to: "/promotions/post/$postId", params: { postId: "new" } })
            }
            className="h-8 bg-[#286cf0] hover:bg-[#1e58cc] text-white text-xs font-medium"
          >
            <Plus className="size-3.5 mr-1.5" />
            New Post
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <PageHeaderBar
          eyebrow="Growth, Stories & Recruitment"
          title="Promotions, Stories, Banners & Careers Hub"
          dateLabel={`Live Website Sync · ${blogs.filter((b) => b.isActive).length} Published Posts · ${careerJobs.filter((j) => j.isActive).length} Open Roles`}
        />

        {/* 6 Tappable Eyris KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
          <TappableKpiTile
            label="Published Posts"
            value={<AnimatedCounter value={blogs.length} format="number" />}
            icon={<BookOpen className="size-4" />}
            active={activeTab === "blogs"}
            subtext={`${blogs.filter((b) => b.isSlider && b.isActive).length} in Hero Slider`}
            onClick={() => setActiveTab("blogs")}
          />
          <TappableKpiTile
            label="App Stories"
            value={<AnimatedCounter value={stories.length} format="number" />}
            icon={<Film className="size-4" />}
            active={activeTab === "stories"}
            subtext={`${stories.filter((s) => s.isActive).length} live in apps`}
            onClick={() => setActiveTab("stories")}
          />
          <TappableKpiTile
            label="Offer Banners"
            value={<AnimatedCounter value={banners.length} format="number" />}
            icon={<Gift className="size-4" />}
            active={activeTab === "banners"}
            subtext={`${banners.filter((b) => b.isActive).length} active ads`}
            onClick={() => setActiveTab("banners")}
          />
          <TappableKpiTile
            label="Open Job Roles"
            value={<AnimatedCounter value={careerJobs.length} format="number" />}
            icon={<Briefcase className="size-4" />}
            active={activeTab === "careers"}
            subtext={`${careerJobs.filter((j) => j.isActive).length} active hiring`}
            onClick={() => setActiveTab("careers")}
          />
          <TappableKpiTile
            label="Job Applicants"
            value={<AnimatedCounter value={totalApplicants} format="number" />}
            icon={<Users className="size-4" />}
            subtext="Review in Leads Hub"
            onClick={() => void navigate({ to: "/leads" })}
          />
          <TappableKpiTile
            label="Website SEO Pages"
            value={<AnimatedCounter value={seoPages.length} format="number" />}
            icon={<Globe className="size-4" />}
            active={activeTab === "seo"}
            subtext="Indexed sitemap routes"
            onClick={() => setActiveTab("seo")}
          />
        </div>

        {/* Clean Daylight Hero Slider Manager */}
        {activeSlide ? (
          <PanelCard
            title={`Featured Hero Slider (${heroSlides.length} Active Slides)`}
            icon={<Megaphone className="size-4" />}
            actions={
              <div className="flex items-center gap-2">
                <span className="text-xs text-[#717680] tabular-nums">
                  {(slideIndex % heroSlides.length) + 1} / {heroSlides.length}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setSlideIndex((prev) =>
                      prev === 0 ? heroSlides.length - 1 : prev - 1
                    )
                  }
                  className="h-7 px-2 border-[#d5d7da] bg-white text-[#171717]"
                >
                  <ChevronLeft className="size-4" />
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setSlideIndex((prev) => (prev + 1) % heroSlides.length)
                  }
                  className="h-7 px-2 border-[#d5d7da] bg-white text-[#171717]"
                >
                  <ChevronRight className="size-4" />
                </Button>
              </div>
            }
          >
            <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-center rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-4">
              <div className="md:col-span-4 h-36 rounded-lg overflow-hidden border border-[#e5e5e5] bg-white relative">
                {activeSlide.image ? (
                  <img
                    src={activeSlide.image}
                    alt={activeSlide.title}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="h-full w-full flex items-center justify-center bg-white">
                    <Megaphone className="size-7 text-[#286cf0]" />
                  </div>
                )}
                <span className="absolute top-2 left-2 rounded-md border border-[#e5e5e5] bg-white/95 px-2 py-0.5 text-[10px] font-semibold text-[#171717]">
                  {activeSlide.badge}
                </span>
              </div>

              <div className="md:col-span-8 space-y-2.5">
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium text-[#717680]">
                  <span className="rounded-md border border-[#e5e5e5] bg-white px-2 py-0.5 text-[#171717]">
                    {activeSlide.type}
                  </span>
                  <span>Live on withquickpress.com &amp; customer app</span>
                </div>
                <h3 className="text-base font-semibold text-[#171717]">
                  {activeSlide.title}
                </h3>
                <p className="text-xs text-[#717680] line-clamp-2">{activeSlide.desc}</p>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {activeSlide.blog ? (
                    <>
                      <Button
                        type="button"
                        size="sm"
                        onClick={() =>
                          void navigate({
                            to: "/promotions/post/$postId",
                            params: { postId: activeSlide.blog!.id || activeSlide.blog!._id },
                          })
                        }
                        className="h-7 bg-[#286cf0] hover:bg-[#1e58cc] text-white text-xs"
                      >
                        <Edit3 className="size-3.5 mr-1" />
                        Edit Post
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={async () => {
                          await updateAdminBlog(activeSlide.blog!._id || activeSlide.blog!.id, {
                            isSlider: false,
                          });
                          toast.success("Removed post from hero slider.");
                          await refreshAll();
                        }}
                        className="h-7 border-[#d5d7da] bg-white text-xs text-[#171717]"
                      >
                        Remove from Slider
                      </Button>
                    </>
                  ) : null}
                  {activeSlide.banner ? (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => {
                        setEditingBanner(activeSlide.banner!);
                        setBannerDialogOpen(true);
                      }}
                      className="h-7 bg-[#286cf0] hover:bg-[#1e58cc] text-white text-xs"
                    >
                      <Edit3 className="size-3.5 mr-1" />
                      Edit Banner
                    </Button>
                  ) : null}
                </div>
              </div>
            </div>
          </PanelCard>
        ) : null}

        {/* Filter Bar */}
        <PromotionsFilterToolbar
          filters={filters}
          segmentLabel={segmentLabel}
          segmentOptions={segmentOptions}
          onChange={setFilters}
          onReset={() => setFilters(DEFAULT_PROMOTIONS_FILTERS)}
        />

        {/* Workspace Container with Clean Tabs + Cards/Table Switch */}
        <PanelCard
          title="Content, Campaigns & Hiring Console"
          icon={<Layers className="size-4" />}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex flex-wrap items-center gap-1 rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-1">
                {(
                  [
                    { id: "blogs", label: `Posts (${blogs.length})` },
                    { id: "stories", label: `Stories (${stories.length})` },
                    { id: "banners", label: `Banners (${banners.length})` },
                    { id: "careers", label: `Jobs (${careerJobs.length})` },
                    { id: "seo", label: `SEO (${seoPages.length})` },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setActiveTab(t.id)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                      activeTab === t.id
                        ? "bg-white text-[#286cf0] border border-[#e5e5e5] shadow-2xs"
                        : "text-[#717680] hover:text-[#171717]"
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {activeTab !== "seo" ? (
                <div className="inline-flex rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setViewMode("cards")}
                    className={`inline-flex items-center gap-1 rounded-md px-2 py-1 cursor-pointer ${
                      viewMode === "cards"
                        ? "bg-white text-[#171717] shadow-2xs"
                        : "text-[#717680]"
                    }`}
                  >
                    <LayoutGrid className="size-3.5" />
                    Cards
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode("table")}
                    className={`inline-flex items-center gap-1 rounded-md px-2 py-1 cursor-pointer ${
                      viewMode === "table"
                        ? "bg-white text-[#171717] shadow-2xs"
                        : "text-[#717680]"
                    }`}
                  >
                    <TableIcon className="size-3.5" />
                    Table
                  </button>
                </div>
              ) : null}
            </div>
          }
        >
          {isLoading ? (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {Array.from({ length: 3 }).map((_, idx) => (
                <div key={idx} className="h-56 rounded-lg bg-[#f5f5f5] animate-pulse" />
              ))}
            </div>
          ) : activeTab === "blogs" ? (
            filteredBlogs.length === 0 ? (
              <div className="rounded-lg border border-dashed border-[#e5e5e5] bg-[#fafafa] py-12 text-center space-y-3">
                <BookOpen className="size-8 mx-auto text-[#a4a7ae]" />
                <p className="text-sm font-medium text-[#171717]">No stories match current filter</p>
                <Button
                  type="button"
                  size="sm"
                  onClick={() =>
                    void navigate({ to: "/promotions/post/$postId", params: { postId: "new" } })
                  }
                  className="bg-[#286cf0] hover:bg-[#1e58cc] text-white text-xs"
                >
                  <Plus className="size-3.5 mr-1.5" />
                  Create Story Post
                </Button>
              </div>
            ) : viewMode === "table" ? (
              <div className="overflow-x-auto">
                <table className="table-default">
                  <thead>
                    <tr>
                      <th>Title</th>
                      <th>Category</th>
                      <th>Author</th>
                      <th>Slug</th>
                      <th>Slider</th>
                      <th>Status</th>
                      <th className="text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredBlogs.map((blog) => (
                      <tr
                        key={blog._id || blog.id}
                        onClick={() =>
                          void navigate({
                            to: "/promotions/post/$postId",
                            params: { postId: blog.id || blog._id },
                          })
                        }
                        className="cursor-pointer hover:bg-[#fafafa]"
                      >
                        <td className="max-w-[260px]">
                          <div className="font-medium text-[#171717] truncate">{blog.title}</div>
                          <div className="text-xs text-[#717680] truncate">{blog.excerpt}</div>
                        </td>
                        <td>
                          <span className="rounded-md border border-[#e5e5e5] bg-[#fafafa] px-2 py-0.5 text-xs">
                            {blog.category}
                          </span>
                        </td>
                        <td className="text-xs text-[#171717]">{blog.author}</td>
                        <td className="text-xs font-mono text-[#717680]">/blog/{blog.slug}</td>
                        <td className="text-xs">{blog.isSlider ? "In Slider" : "Standard"}</td>
                        <td>
                          <StatusPill status={blog.isActive ? "Active" : "Draft"} />
                        </td>
                        <td className="text-right">
                          <div className="inline-flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                void navigate({
                                  to: "/promotions/post/$postId",
                                  params: { postId: blog.id || blog._id },
                                })
                              }
                              className="h-7 border-[#d5d7da] bg-white text-xs"
                            >
                              Edit
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={async () => {
                                if (!confirm(`Delete "${blog.title}"?`)) return;
                                await deleteAdminBlog(blog._id || blog.id);
                                toast.success("Post deleted.");
                                await refreshAll();
                              }}
                              className="h-7 px-2 border-[#d5d7da] text-[#717680] hover:text-[#eb4137]"
                            >
                              <Trash2 className="size-3.5" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {filteredBlogs.map((blog) => (
                  <div
                    key={blog._id || blog.id}
                    className="rounded-lg border border-[#e5e5e5] bg-white overflow-hidden flex flex-col justify-between transition-colors hover:border-[#d5d7da]"
                  >
                    <div>
                      <div className="h-44 w-full bg-[#fafafa] border-b border-[#e5e5e5] relative overflow-hidden">
                        {blog.coverImage ? (
                          <img
                            src={blog.coverImage}
                            alt={blog.title}
                            className="h-full w-full object-cover"
                          />
                        ) : null}
                        <span className="absolute top-2.5 left-2.5 rounded-md border border-[#e5e5e5] bg-white/95 px-2 py-0.5 text-[11px] font-medium text-[#171717]">
                          {blog.category}
                        </span>
                        {blog.videoUrl ? (
                          <span className="absolute top-2.5 right-2.5 inline-flex items-center gap-1 rounded-md border border-[#e5e5e5] bg-white/95 px-2 py-0.5 text-[11px] font-medium text-[#286cf0]">
                            <Video className="size-3" />
                            Video
                          </span>
                        ) : null}
                      </div>

                      <div className="p-4 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-mono text-[#717680]">
                            #{blog.priority || 1}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={async () => {
                                await updateAdminBlog(blog._id || blog.id, {
                                  isSlider: !blog.isSlider,
                                });
                                await refreshAll();
                              }}
                              className={`rounded-md border px-2 py-0.5 text-[11px] font-medium cursor-pointer ${
                                blog.isSlider
                                  ? "border-[#286cf0]/30 bg-[#286cf0]/10 text-[#286cf0]"
                                  : "border-[#e5e5e5] bg-[#fafafa] text-[#717680]"
                              }`}
                            >
                              {blog.isSlider ? "Hero Slider" : "Add to Slider"}
                            </button>
                            <StatusPill status={blog.isActive ? "Published" : "Draft"} />
                          </div>
                        </div>

                        <h4 className="text-sm font-semibold text-[#171717] line-clamp-2">
                          {blog.title}
                        </h4>
                        <p className="text-xs text-[#717680] line-clamp-2">{blog.excerpt}</p>
                        {blog.slug ? (
                          <div className="text-[11px] font-mono text-[#286cf0] truncate">
                            /blog/{blog.slug}
                          </div>
                        ) : null}
                      </div>
                    </div>

                    <div className="px-4 py-3 border-t border-[#e5e5e5] bg-[#fafafa] flex items-center justify-between gap-2 text-xs">
                      <span className="text-[#717680] truncate">
                        {blog.author} · {blog.readTime}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        {blog.slug ? (
                          <a
                            href={`https://withquickpress.com/blog/${blog.slug}`}
                            target="_blank"
                            rel="noreferrer"
                            className="p-1.5 rounded-md text-[#717680] hover:text-[#286cf0] hover:bg-white"
                            title="Open live article"
                          >
                            <ExternalLink className="size-3.5" />
                          </a>
                        ) : null}
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            void navigate({
                              to: "/promotions/post/$postId",
                              params: { postId: blog.id || blog._id },
                            })
                          }
                          className="h-7 border-[#d5d7da] bg-white text-xs text-[#171717]"
                        >
                          <Edit3 className="size-3 mr-1" />
                          Edit
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={async () => {
                            if (!confirm(`Delete "${blog.title}"?`)) return;
                            await deleteAdminBlog(blog._id || blog.id);
                            toast.success("Post deleted.");
                            await refreshAll();
                          }}
                          className="h-7 px-2 border-[#d5d7da] bg-white text-[#717680] hover:text-[#eb4137]"
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : activeTab === "stories" ? (
            filteredStories.length === 0 ? (
              <div className="rounded-lg border border-dashed border-[#e5e5e5] bg-[#fafafa] py-12 text-center space-y-3">
                <Film className="size-8 mx-auto text-[#a4a7ae]" />
                <p className="text-sm font-medium text-[#171717]">No app stories found</p>
                <div className="flex items-center justify-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => openNewStory(true)}
                    className="border-[#d5d7da] bg-white text-xs"
                  >
                    <Link2 className="size-3.5 mr-1.5" />
                    New Google Form Story
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => openNewStory(false)}
                    className="bg-[#286cf0] hover:bg-[#1e58cc] text-white text-xs"
                  >
                    <Plus className="size-3.5 mr-1.5" />
                    New Story
                  </Button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {filteredStories.map((story) => (
                  <div
                    key={story._id || story.id}
                    className="rounded-lg border border-[#e5e5e5] bg-white p-4 flex flex-col justify-between space-y-3.5"
                  >
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-mono text-[#717680]">
                            #{story.priority || 1}
                          </span>
                          <span className="rounded-md bg-[#286cf0]/10 border border-[#286cf0]/20 px-2 py-0.5 text-[10px] font-semibold text-[#286cf0]">
                            {story.badge}
                          </span>
                          <span className="rounded-md border border-[#e5e5e5] bg-[#fafafa] px-2 py-0.5 text-[10px] uppercase text-[#717680]">
                            {story.audience || "riders"}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            await updateAdminStory(story._id || story.id, {
                              isActive: !story.isActive,
                            });
                            await refreshAll();
                          }}
                          className="cursor-pointer"
                        >
                          <StatusPill status={story.isActive ? "Active" : "Paused"} />
                        </button>
                      </div>

                      <div className="flex items-start gap-3">
                        <div className="size-14 rounded-lg border border-[#e5e5e5] bg-[#fafafa] flex items-center justify-center shrink-0 overflow-hidden">
                          {story.imageUrl ? (
                            <img
                              src={story.imageUrl}
                              alt={story.title}
                              className="size-full object-cover"
                            />
                          ) : (
                            <StoryVisualIcon iconKey={story.icon} className="size-5 text-[#286cf0]" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <h4 className="text-sm font-semibold text-[#171717] truncate">
                            {story.title}
                          </h4>
                          <p className="text-xs text-[#717680] line-clamp-2 mt-0.5">
                            {story.tagline}
                          </p>
                        </div>
                      </div>

                      {(story.points || []).length > 0 ? (
                        <div className="rounded-md border border-[#e5e5e5] bg-[#fafafa] p-2.5 space-y-1 text-xs text-[#171717]">
                          {story.points.slice(0, 3).map((pt, i) => (
                            <div key={i} className="truncate">
                              • {pt}
                            </div>
                          ))}
                        </div>
                      ) : null}
                    </div>

                    <div className="pt-2.5 border-t border-[#e5e5e5] flex items-center justify-between text-xs">
                      <span className="truncate max-w-[170px] font-mono text-[11px] text-[#717680]">
                        {story.ctaAction || "/"}
                      </span>
                      <div className="flex items-center gap-1">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setEditingStory(story);
                            setStoryDialogOpen(true);
                          }}
                          className="h-7 border-[#d5d7da] bg-white text-xs text-[#171717]"
                        >
                          <Edit3 className="size-3 mr-1" />
                          Edit
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={async () => {
                            if (!confirm(`Delete "${story.title}"?`)) return;
                            await deleteAdminStory(story._id || story.id);
                            toast.success("Story deleted.");
                            await refreshAll();
                          }}
                          className="h-7 px-2 border-[#d5d7da] bg-white text-[#717680] hover:text-[#eb4137]"
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : activeTab === "banners" ? (
            filteredBanners.length === 0 ? (
              <div className="rounded-lg border border-dashed border-[#e5e5e5] bg-[#fafafa] py-12 text-center space-y-3">
                <Gift className="size-8 mx-auto text-[#a4a7ae]" />
                <p className="text-sm font-medium text-[#171717]">No offer banners found</p>
                <Button
                  size="sm"
                  onClick={openNewBanner}
                  className="bg-[#286cf0] hover:bg-[#1e58cc] text-white text-xs"
                >
                  <Plus className="size-3.5 mr-1.5" />
                  Create Offer Banner
                </Button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {filteredBanners.map((banner) => (
                  <div
                    key={banner._id || banner.id}
                    className="rounded-lg border border-[#e5e5e5] bg-white overflow-hidden flex flex-col justify-between"
                  >
                    <div>
                      {banner.imageUrl ? (
                        <img
                          src={banner.imageUrl}
                          alt={banner.title}
                          className="h-32 w-full object-cover border-b border-[#e5e5e5]"
                        />
                      ) : null}
                      <div className="p-4 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="rounded-md bg-[#286cf0]/10 border border-[#286cf0]/20 px-2 py-0.5 text-[10px] font-semibold text-[#286cf0]">
                            {banner.badge || "Sponsored"}
                          </span>
                          <StatusPill status={banner.isActive ? "Active" : "Paused"} />
                        </div>
                        <h4 className="text-sm font-semibold text-[#171717]">{banner.title}</h4>
                        <p className="text-xs text-[#717680] line-clamp-2">{banner.subtitle}</p>
                        <div className="text-[11px] text-[#717680] font-mono truncate">
                          {banner.audience} · {banner.ctaLink || "/services"}
                        </div>
                      </div>
                    </div>

                    <div className="px-4 py-3 border-t border-[#e5e5e5] bg-[#fafafa] flex items-center justify-between text-xs">
                      <span className="text-[#717680]">Priority #{banner.priority}</span>
                      <div className="flex items-center gap-1">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setEditingBanner(banner);
                            setBannerDialogOpen(true);
                          }}
                          className="h-7 border-[#d5d7da] bg-white text-xs text-[#171717]"
                        >
                          <Edit3 className="size-3 mr-1" />
                          Edit
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={async () => {
                            if (!confirm(`Delete banner "${banner.title}"?`)) return;
                            await deleteAdminBanner(banner._id || banner.id);
                            toast.success("Banner deleted.");
                            await refreshAll();
                          }}
                          className="h-7 px-2 border-[#d5d7da] bg-white text-[#717680] hover:text-[#eb4137]"
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : activeTab === "careers" ? (
            filteredJobs.length === 0 ? (
              <div className="rounded-lg border border-dashed border-[#e5e5e5] bg-[#fafafa] py-12 text-center space-y-3">
                <Briefcase className="size-8 mx-auto text-[#a4a7ae]" />
                <p className="text-sm font-medium text-[#171717]">No open job roles found</p>
                <Button
                  size="sm"
                  onClick={() =>
                    void navigate({ to: "/promotions/job/$jobId", params: { jobId: "new" } })
                  }
                  className="bg-[#286cf0] hover:bg-[#1e58cc] text-white text-xs"
                >
                  <Plus className="size-3.5 mr-1.5" />
                  Post New Job Opening
                </Button>
              </div>
            ) : viewMode === "table" ? (
              <div className="overflow-x-auto">
                <table className="table-default">
                  <thead>
                    <tr>
                      <th>Role Title</th>
                      <th>Department</th>
                      <th>Location &amp; Mode</th>
                      <th>Experience &amp; Salary</th>
                      <th>Applicants</th>
                      <th>Status</th>
                      <th className="text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredJobs.map((job) => (
                      <tr
                        key={job._id || job.id}
                        onClick={() =>
                          void navigate({
                            to: "/promotions/job/$jobId",
                            params: { jobId: job.id || job._id || slugifyFallback(job.title) },
                          })
                        }
                        className="cursor-pointer hover:bg-[#fafafa]"
                      >
                        <td>
                          <div className="font-medium text-[#171717]">{job.title}</div>
                          <div className="text-xs text-[#717680]">
                            {(job.requirements || []).length} requirements · {(job.skills || []).length} skills
                          </div>
                        </td>
                        <td>{job.department}</td>
                        <td className="text-xs">
                          {job.location} {job.workMode ? `(${job.workMode})` : ""}
                        </td>
                        <td className="text-xs">
                          <div>{job.experience}</div>
                          {job.salaryRange ? (
                            <div className="text-[#00a85b] font-medium">{job.salaryRange}</div>
                          ) : null}
                        </td>
                        <td className="tabular-nums font-medium">{job.applicantsCount ?? 0}</td>
                        <td>
                          <StatusPill status={job.isActive ? "Active" : "Paused"} />
                        </td>
                        <td className="text-right">
                          <div className="inline-flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                void navigate({
                                  to: "/promotions/job/$jobId",
                                  params: { jobId: job.id || job._id || slugifyFallback(job.title) },
                                })
                              }
                              className="h-7 border-[#d5d7da] bg-white text-xs"
                            >
                              Edit
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={async () => {
                                if (!confirm(`Delete job "${job.title}"?`)) return;
                                await deleteAdminCareerJob(job._id || job.id);
                                toast.success("Job role deleted.");
                                await refreshAll();
                              }}
                              className="h-7 px-2 border-[#d5d7da] text-[#717680] hover:text-[#eb4137]"
                            >
                              <Trash2 className="size-3.5" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {filteredJobs.map((job) => {
                  const jSlug = job.slug || slugifyFallback(job.title);
                  return (
                    <div
                      key={job._id || job.id}
                      className="rounded-lg border border-[#e5e5e5] bg-white p-4 flex flex-col justify-between space-y-3.5"
                    >
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="rounded-md border border-[#e5e5e5] bg-[#fafafa] px-2 py-0.5 text-[11px] font-medium text-[#171717]">
                            {job.department}
                          </span>
                          <div className="flex items-center gap-1.5">
                            {job.applicantsCount ? (
                              <span className="rounded-md border border-[#286cf0]/25 bg-[#286cf0]/10 px-2 py-0.5 text-[10px] font-semibold text-[#286cf0]">
                                {job.applicantsCount} applicants
                              </span>
                            ) : null}
                            <StatusPill status={job.isActive ? "Active" : "Paused"} />
                          </div>
                        </div>

                        <div>
                          <h4 className="text-sm font-semibold text-[#171717]">{job.title}</h4>
                          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#717680]">
                            <span className="inline-flex items-center gap-1">
                              <MapPin className="size-3 text-[#286cf0]" />
                              {job.location}
                            </span>
                            <span>·</span>
                            <span>{job.type}</span>
                            {job.workMode ? (
                              <>
                                <span>·</span>
                                <span>{job.workMode}</span>
                              </>
                            ) : null}
                          </div>
                        </div>

                        <p className="text-xs text-[#717680] line-clamp-2">{job.desc}</p>

                        <div className="flex flex-wrap gap-1.5 text-[11px]">
                          <span className="rounded border border-[#e5e5e5] bg-[#fafafa] px-2 py-0.5 text-[#171717]">
                            Exp: {job.experience}
                          </span>
                          {job.salaryRange ? (
                            <span className="rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-emerald-800 font-medium">
                              {job.salaryRange}
                            </span>
                          ) : null}
                          {(job.requirements || []).length > 0 ? (
                            <span className="rounded border border-[#e5e5e5] bg-[#fafafa] px-2 py-0.5 text-[#717680]">
                              {job.requirements!.length} requirements
                            </span>
                          ) : null}
                        </div>
                      </div>

                      <div className="pt-2.5 border-t border-[#e5e5e5] flex items-center justify-between text-xs">
                        <button
                          type="button"
                          onClick={async () => {
                            await updateAdminCareerJob(job._id || job.id, {
                              isActive: !job.isActive,
                            });
                            await refreshAll();
                          }}
                          className="text-xs font-medium text-[#286cf0] hover:underline cursor-pointer"
                        >
                          {job.isActive ? "Pause Hiring" : "Activate Role"}
                        </button>
                        <div className="flex items-center gap-1">
                          <a
                            href={`https://withquickpress.com/careers/${jSlug}`}
                            target="_blank"
                            rel="noreferrer"
                            className="p-1.5 rounded-md text-[#717680] hover:text-[#286cf0] hover:bg-[#fafafa]"
                            title="Open live job listing"
                          >
                            <ExternalLink className="size-3.5" />
                          </a>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              void navigate({
                                to: "/promotions/job/$jobId",
                                params: { jobId: job.id || job._id || jSlug },
                              })
                            }
                            className="h-7 border-[#d5d7da] bg-white text-xs text-[#171717]"
                          >
                            <Edit3 className="size-3 mr-1" />
                            Edit
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={async () => {
                              if (!confirm(`Delete job "${job.title}"?`)) return;
                              await deleteAdminCareerJob(job._id || job.id);
                              toast.success("Job role deleted.");
                              await refreshAll();
                            }}
                            className="h-7 px-2 border-[#d5d7da] bg-white text-[#717680] hover:text-[#eb4137]"
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredSeoPages.map((page) => (
                <div
                  key={page.slug}
                  className="rounded-lg border border-[#e5e5e5] bg-white p-4 flex flex-col justify-between space-y-3"
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="rounded-md border border-[#286cf0]/25 bg-[#286cf0]/10 px-2 py-0.5 text-[11px] font-mono text-[#286cf0]">
                        /{page.slug}
                      </span>
                      <span className="rounded-md border border-[#e5e5e5] bg-[#fafafa] px-2 py-0.5 text-[10px] font-mono text-[#717680]">
                        {page.schemaType}
                      </span>
                    </div>
                    <h4 className="text-sm font-semibold text-[#171717]">{page.navLabel}</h4>
                    <p className="text-xs font-medium text-[#286cf0] line-clamp-1">
                      {page.seoTitle}
                    </p>
                    <p className="text-xs text-[#717680] line-clamp-2">{page.metaDescription}</p>
                  </div>

                  <div className="pt-2.5 border-t border-[#e5e5e5] flex items-center justify-between">
                    <a
                      href={`https://withquickpress.com/${page.slug}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#717680] hover:text-[#286cf0]"
                    >
                      Open Page
                      <ExternalLink className="size-3" />
                    </a>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setEditingSeo({ ...page });
                        setSeoDialogOpen(true);
                      }}
                      className="h-7 border-[#d5d7da] bg-white text-xs text-[#171717]"
                    >
                      <Edit3 className="size-3 mr-1" />
                      Edit Metadata
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </PanelCard>
      </div>

      <StoryEditorDialog
        open={storyDialogOpen}
        initialStory={editingStory}
        onClose={() => setStoryDialogOpen(false)}
        onSave={handleSaveStory}
      />

      <BannerEditorDialog
        open={bannerDialogOpen}
        initialBanner={editingBanner}
        onClose={() => setBannerDialogOpen(false)}
        onSave={handleSaveBanner}
      />

      {/* Wide Eyris Website SEO Edit Dialog */}
      <Dialog open={seoDialogOpen} onOpenChange={(v) => (!v ? setSeoDialogOpen(false) : null)}>
        <DialogContent className="sm:max-w-[780px] max-h-[90vh] overflow-y-auto bg-white border-[#e5e5e5]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-semibold text-[#171717]">
              <Globe className="size-4 text-[#286cf0]" />
              <span>Edit Search &amp; Page Copy · /{editingSeo?.slug}</span>
            </DialogTitle>
          </DialogHeader>
          {editingSeo ? (
            <div className="space-y-3.5 text-xs pt-2">
              <div>
                <label className="font-medium text-[#171717] block mb-1">
                  SEO Title ({editingSeo.seoTitle.length}/65)
                </label>
                <Input
                  value={editingSeo.seoTitle}
                  onChange={(e) => setEditingSeo({ ...editingSeo, seoTitle: e.target.value })}
                  className="h-9 border-[#d5d7da] bg-white text-xs"
                />
              </div>
              <div>
                <label className="font-medium text-[#171717] block mb-1">
                  Meta Description ({editingSeo.metaDescription.length}/160)
                </label>
                <Textarea
                  rows={2}
                  value={editingSeo.metaDescription}
                  onChange={(e) =>
                    setEditingSeo({ ...editingSeo, metaDescription: e.target.value })
                  }
                  className="border-[#d5d7da] bg-white text-xs"
                />
              </div>
              <div>
                <label className="font-medium text-[#171717] block mb-1">Focus Keywords</label>
                <Input
                  value={editingSeo.focusKeywords || ""}
                  onChange={(e) =>
                    setEditingSeo({ ...editingSeo, focusKeywords: e.target.value })
                  }
                  className="h-9 border-[#d5d7da] bg-white text-xs font-mono"
                />
              </div>
              <div>
                <label className="font-medium text-[#171717] block mb-1">Page Headline (H1)</label>
                <Input
                  value={editingSeo.headline || ""}
                  onChange={(e) => setEditingSeo({ ...editingSeo, headline: e.target.value })}
                  className="h-9 border-[#d5d7da] bg-white text-xs"
                />
              </div>
              <div>
                <label className="font-medium text-[#171717] block mb-1">Intro Summary</label>
                <Textarea
                  rows={2}
                  value={editingSeo.intro || ""}
                  onChange={(e) => setEditingSeo({ ...editingSeo, intro: e.target.value })}
                  className="border-[#d5d7da] bg-white text-xs"
                />
              </div>
              <div>
                <label className="font-medium text-[#171717] block mb-1">
                  Additional Page Content (## Headings &amp; - Bullets)
                </label>
                <Textarea
                  rows={5}
                  value={editingSeo.extraContent || ""}
                  onChange={(e) =>
                    setEditingSeo({ ...editingSeo, extraContent: e.target.value })
                  }
                  className="border-[#d5d7da] bg-white text-xs font-mono"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-[#e5e5e5]">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setSeoDialogOpen(false)}
                  className="h-8 border-[#d5d7da] bg-white text-xs"
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={savingSeo}
                  onClick={() => void handleSaveSeoPage()}
                  className="h-8 bg-[#286cf0] hover:bg-[#1e58cc] text-white text-xs"
                >
                  {savingSeo ? "Saving..." : "Save Page Metadata"}
                </Button>
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </AdminShell>
  );
}


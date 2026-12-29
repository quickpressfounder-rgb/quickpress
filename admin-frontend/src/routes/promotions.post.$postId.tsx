import type React from "react";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowRight,
  Bold,
  BookOpen,
  Check,
  Crop,
  ExternalLink,
  Globe,
  Heading2,
  Heading3,
  Link2,
  List,
  Plus,
  Save,
  Trash2,
  Video,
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
import { ThumbnailCropDialog } from "../components/promotions/ThumbnailCropDialog";
import {
  createAdminBlog,
  fetchAdminBlogs,
  updateAdminBlog,
  type AdminBlog,
  type BlogLinkItem,
} from "../api/promotions";
import { adminHead } from "../lib/head";
import { requireAdminSession } from "../lib/require-admin-session";

export const Route = createFileRoute("/promotions/post/$postId")({
  beforeLoad: requireAdminSession,
  ssr: false,
  head: ({ params }) =>
    adminHead(
      params.postId === "new" ? "New Story Post" : "Edit Story Post",
      "Full-width article editor, thumbnail crop studio, formatting links & live website preview"
    ),
  component: PromotionsPostStudioPage,
});

const CATEGORY_OPTIONS = [
  "Technology",
  "Company News",
  "Fabric Care",
  "Partner Stories",
  "Sustainability",
  "Operations",
];

function slugifyTitle(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function renderPreviewInline(text: string): React.ReactNode[] {
  const tokens: React.ReactNode[] = [];
  const pattern = /\[([^\]]+)\]\((https?:\/\/[^)\s]+|\/[^)\s]+)\)|\*\*([^*]+)\*\*/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  let k = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIdx) tokens.push(text.slice(lastIdx, match.index));
    if (match[1] && match[2]) {
      tokens.push(
        <a
          key={`l-${k++}`}
          href={match[2]}
          target="_blank"
          rel="noreferrer"
          className="text-[#048A4C] font-semibold underline decoration-[#05AC5F]/50 underline-offset-4"
        >
          {match[1]}
        </a>
      );
    } else if (match[3]) {
      tokens.push(
        <strong key={`b-${k++}`} className="font-bold text-[#0C0C0C]">
          {match[3]}
        </strong>
      );
    }
    lastIdx = pattern.lastIndex;
  }
  if (lastIdx < text.length) tokens.push(text.slice(lastIdx));
  return tokens.length > 0 ? tokens : [text];
}

function ArticleRichPreview({ content }: { content: string }) {
  const blocks = content
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter(Boolean);

  if (blocks.length === 0) {
    return (
      <p className="text-sm text-[#717680] italic">
        Start writing your story on the left to preview headings, bullet points, and clickable links here.
      </p>
    );
  }

  return (
    <div className="space-y-4">
      {blocks.map((block, idx) => {
        if (block.startsWith("### ")) {
          return (
            <h4 key={idx} className="text-base font-bold text-[#0C0C0C] pt-1">
              {renderPreviewInline(block.slice(4).trim())}
            </h4>
          );
        }
        if (block.startsWith("## ") || block.startsWith("# ")) {
          const text = block.startsWith("## ") ? block.slice(3).trim() : block.slice(2).trim();
          return (
            <h3 key={idx} className="text-lg font-bold text-[#0C0C0C] pt-2">
              {renderPreviewInline(text)}
            </h3>
          );
        }
        const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
        if (lines.length > 0 && lines.every((l) => l.startsWith("- ") || l.startsWith("* "))) {
          return (
            <ul key={idx} className="list-disc pl-5 space-y-1 text-sm text-[#333333]">
              {lines.map((ln, lIdx) => (
                <li key={lIdx}>{renderPreviewInline(ln.slice(2).trim())}</li>
              ))}
            </ul>
          );
        }
        return (
          <p key={idx} className="text-sm text-[#333333] leading-relaxed whitespace-pre-line">
            {block.split("\n").map((line, lIdx, arr) => (
              <Fragment key={lIdx}>
                {renderPreviewInline(line)}
                {lIdx < arr.length - 1 ? <br /> : null}
              </Fragment>
            ))}
          </p>
        );
      })}
    </div>
  );
}

function PromotionsPostStudioPage() {
  const { postId } = Route.useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const contentRef = useRef<HTMLTextAreaElement | null>(null);
  const isNew = postId === "new";

  const { data: allBlogs = [], isLoading } = useQuery<AdminBlog[]>({
    queryKey: ["admin-promotions-blogs"],
    queryFn: fetchAdminBlogs,
    staleTime: 10_000,
  });

  const existingBlog = useMemo(() => {
    if (isNew) return null;
    return (
      allBlogs.find(
        (b) => b.id === postId || b._id === postId || b.slug === postId
      ) ?? null
    );
  }, [allBlogs, isNew, postId]);

  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [category, setCategory] = useState("Technology");
  const [author, setAuthor] = useState("Himanshu Pal");
  const [authorRole, setAuthorRole] = useState("Founder & Chief Executive Officer");
  const [readTime, setReadTime] = useState("4 min read");
  const [excerpt, setExcerpt] = useState("");
  const [content, setContent] = useState("");
  const [coverImage, setCoverImage] = useState(
    "https://images.unsplash.com/photo-1545173168-9f1947eebb7f?auto=format&fit=crop&w=1200&q=80"
  );
  const [videoUrl, setVideoUrl] = useState("");
  const [ctaText, setCtaText] = useState("");
  const [ctaUrl, setCtaUrl] = useState("");
  const [links, setLinks] = useState<BlogLinkItem[]>([]);
  const [seoTitle, setSeoTitle] = useState("");
  const [metaDescription, setMetaDescription] = useState("");
  const [focusKeywords, setFocusKeywords] = useState("");
  const [priority, setPriority] = useState<number>(1);
  const [isSlider, setIsSlider] = useState<boolean>(true);
  const [isFeatured, setIsFeatured] = useState<boolean>(true);
  const [isActive, setIsActive] = useState<boolean>(true);

  const [cropOpen, setCropOpen] = useState(false);
  const [showLinkBox, setShowLinkBox] = useState(false);
  const [inlineLinkLabel, setInlineLinkLabel] = useState("");
  const [inlineLinkUrl, setInlineLinkUrl] = useState("");
  const [saving, setSaving] = useState(false);
  const [hydratedId, setHydratedId] = useState<string>("");

  useEffect(() => {
    if (isNew) {
      if (hydratedId !== "new") {
        setPriority(allBlogs.length + 1);
        setHydratedId("new");
      }
      return;
    }
    if (!existingBlog) return;
    const key = existingBlog._id || existingBlog.id;
    if (hydratedId === key) return;
    setTitle(existingBlog.title || "");
    setSlug(existingBlog.slug || "");
    setCategory(existingBlog.category || "Technology");
    setAuthor(existingBlog.author || "Himanshu Pal");
    setAuthorRole(existingBlog.authorRole || "Founder & Chief Executive Officer");
    setReadTime(existingBlog.readTime || "4 min read");
    setExcerpt(existingBlog.excerpt || "");
    setContent(existingBlog.content || "");
    setCoverImage(existingBlog.coverImage || "");
    setVideoUrl(existingBlog.videoUrl || "");
    setCtaText(existingBlog.ctaText || "");
    setCtaUrl(existingBlog.ctaUrl || "");
    setLinks(Array.isArray(existingBlog.links) ? existingBlog.links : []);
    setSeoTitle(existingBlog.seoTitle || "");
    setMetaDescription(existingBlog.metaDescription || "");
    setFocusKeywords(existingBlog.focusKeywords || "");
    setPriority(existingBlog.priority ?? 1);
    setIsSlider(Boolean(existingBlog.isSlider));
    setIsFeatured(Boolean(existingBlog.isFeatured));
    setIsActive(existingBlog.isActive !== false);
    setHydratedId(key);
  }, [isNew, existingBlog, allBlogs.length, hydratedId]);

  const insertAtCursor = (snippet: string) => {
    const el = contentRef.current;
    if (!el) {
      setContent((prev) => (prev ? `${prev}\n${snippet}` : snippet));
      return;
    }
    const start = el.selectionStart ?? content.length;
    const end = el.selectionEnd ?? content.length;
    const next = `${content.slice(0, start)}${snippet}${content.slice(end)}`;
    setContent(next);
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + snippet.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const handleInsertInlineLink = () => {
    const cleanUrl = inlineLinkUrl.trim();
    const cleanLabel = inlineLinkLabel.trim() || cleanUrl;
    if (!cleanUrl) {
      toast.error("Enter a valid URL starting with https:// or /");
      return;
    }
    insertAtCursor(`[${cleanLabel}](${cleanUrl})`);
    setInlineLinkLabel("");
    setInlineLinkUrl("");
    setShowLinkBox(false);
  };

  const handleSave = async () => {
    if (!title.trim()) {
      toast.error("Enter a post title before saving.");
      return;
    }
    setSaving(true);
    try {
      const cleanLinks = links.filter((l) => l.url.trim()).map((l) => ({
        label: l.label.trim() || l.url.trim(),
        url: l.url.trim(),
      }));
      const payload: Omit<AdminBlog, "_id" | "id"> = {
        slug: (slug.trim() || slugifyTitle(title)).trim(),
        title: title.trim(),
        excerpt: excerpt.trim(),
        content: content.trim(),
        category,
        coverImage: coverImage.trim(),
        videoUrl: videoUrl.trim(),
        author: author.trim() || "QuickPress Editorial Team",
        authorRole: authorRole.trim() || "Editorial",
        readTime: readTime.trim() || "4 min read",
        links: cleanLinks,
        ctaText: ctaText.trim(),
        ctaUrl: ctaUrl.trim(),
        seoTitle: seoTitle.trim(),
        metaDescription: metaDescription.trim(),
        focusKeywords: focusKeywords.trim(),
        priority: Number(priority) || 1,
        isSlider,
        isFeatured,
        isActive,
      };
      if (isNew || !existingBlog) {
        await createAdminBlog(payload);
        toast.success("Story post published to QuickPress.");
      } else {
        await updateAdminBlog(existingBlog._id || existingBlog.id, payload);
        toast.success("Story post updated.");
      }
      await queryClient.invalidateQueries({ queryKey: ["admin-promotions-blogs"] });
      void navigate({ to: "/promotions" });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save story post");
    } finally {
      setSaving(false);
    }
  };

  const computedSlug = slugifyTitle(slug.trim() || title || "story-post");

  return (
    <AdminShell
      title={isNew ? "Publish Story / Article" : `Edit Story · ${title || postId}`}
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
              href={`https://withquickpress.com/blog/${computedSlug}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa]"
            >
              <Globe className="size-3.5 text-[#286cf0]" />
              View Live URL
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
            {saving ? "Saving..." : isNew ? "Publish Post" : "Save Changes"}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <PageHeaderBar
          eyebrow="Promotions & Stories Studio"
          title={isNew ? "Create New Story / Newsroom Post" : `Edit: ${existingBlog?.title || title}`}
          dateLabel={`Live URL: https://withquickpress.com/blog/${computedSlug}`}
        />

        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* LEFT: Full-Width Structured Editor */}
          <div className="xl:col-span-7 space-y-4">
            <PanelCard title="Post Details & Attribution" icon={<BookOpen className="size-4" />}>
              <div className="space-y-4 text-xs">
                <div>
                  <label className="font-medium text-[#171717] block mb-1">Article / Story Title *</label>
                  <Input
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. The Challenge Faced by Neighborhood Laundry & Ironing Shops"
                    className="h-10 border-[#d5d7da] bg-white text-sm font-medium text-[#171717]"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="font-medium text-[#171717] block mb-1">Category</label>
                    <Select value={category} onValueChange={setCategory}>
                      <SelectTrigger className="h-9 border-[#d5d7da] bg-white text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {CATEGORY_OPTIONS.map((c) => (
                          <SelectItem key={c} value={c}>
                            {c}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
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

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="font-medium text-[#171717] block mb-1">Author Name</label>
                    <Input
                      value={author}
                      onChange={(e) => setAuthor(e.target.value)}
                      className="h-9 border-[#d5d7da] bg-white text-xs"
                    />
                  </div>
                  <div>
                    <label className="font-medium text-[#171717] block mb-1">Author Title / Role</label>
                    <Input
                      value={authorRole}
                      onChange={(e) => setAuthorRole(e.target.value)}
                      className="h-9 border-[#d5d7da] bg-white text-xs"
                    />
                  </div>
                  <div>
                    <label className="font-medium text-[#171717] block mb-1">Read Time</label>
                    <Input
                      value={readTime}
                      onChange={(e) => setReadTime(e.target.value)}
                      placeholder="4 min read"
                      className="h-9 border-[#d5d7da] bg-white text-xs"
                    />
                  </div>
                </div>

                <div>
                  <label className="font-medium text-[#171717] block mb-1">Short Summary / Excerpt</label>
                  <Textarea
                    rows={2}
                    value={excerpt}
                    onChange={(e) => setExcerpt(e.target.value)}
                    placeholder="Concise summary displayed on the article card and top hero slider"
                    className="border-[#d5d7da] bg-white text-xs"
                  />
                </div>
              </div>
            </PanelCard>

            {/* Thumbnail Upload, Crop & Video Panel */}
            <PanelCard
              title="Thumbnail Image, Crop Studio & Video"
              icon={<Crop className="size-4" />}
              actions={
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setCropOpen(true)}
                  className="h-8 bg-[#286cf0] hover:bg-[#1e58cc] text-white text-xs font-medium"
                >
                  <Crop className="size-3.5 mr-1.5" />
                  Upload &amp; Crop Thumbnail
                </Button>
              }
            >
              <div className="space-y-3 text-xs">
                {coverImage ? (
                  <div className="overflow-hidden rounded-lg border border-[#e5e5e5] bg-[#fafafa]">
                    <img
                      src={coverImage}
                      alt={title || "Cover thumbnail"}
                      className="w-full max-h-56 object-cover"
                    />
                  </div>
                ) : null}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="font-medium text-[#171717] block mb-1">Cover Thumbnail URL</label>
                    <Input
                      value={coverImage}
                      onChange={(e) => setCoverImage(e.target.value)}
                      placeholder="https://res.cloudinary.com/..."
                      className="h-9 border-[#d5d7da] bg-white text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="font-medium text-[#171717] mb-1 flex items-center gap-1.5">
                      <Video className="size-3.5 text-[#286cf0]" />
                      <span>Video Embed URL (Optional)</span>
                    </label>
                    <Input
                      value={videoUrl}
                      onChange={(e) => setVideoUrl(e.target.value)}
                      placeholder="https://www.youtube.com/watch?v=..."
                      className="h-9 border-[#d5d7da] bg-white text-xs font-mono"
                    />
                  </div>
                </div>
              </div>
            </PanelCard>

            {/* Full Article Content + Links Formatting Toolbar */}
            <PanelCard title="Full Article Content & Inline Links">
              <div className="space-y-3 text-xs">
                <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => insertAtCursor("\n\n## Section Heading\n\n")}
                    className="h-7 border-[#d5d7da] bg-white text-xs text-[#171717]"
                  >
                    <Heading2 className="size-3.5 mr-1" />
                    Heading
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => insertAtCursor("\n\n### Subheading\n\n")}
                    className="h-7 border-[#d5d7da] bg-white text-xs text-[#171717]"
                  >
                    <Heading3 className="size-3.5 mr-1" />
                    Subheading
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => insertAtCursor("\n- Key bullet point\n- Second bullet point\n")}
                    className="h-7 border-[#d5d7da] bg-white text-xs text-[#171717]"
                  >
                    <List className="size-3.5 mr-1" />
                    Bullets
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => insertAtCursor("**important phrase**")}
                    className="h-7 border-[#d5d7da] bg-white text-xs text-[#171717]"
                  >
                    <Bold className="size-3.5 mr-1" />
                    Bold
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setShowLinkBox((prev) => !prev)}
                    className="h-7 border-[#286cf0]/40 bg-white text-xs text-[#286cf0]"
                  >
                    <Link2 className="size-3.5 mr-1" />
                    Insert Link
                  </Button>
                </div>

                {showLinkBox ? (
                  <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[#286cf0]/30 bg-[#286cf0]/5 p-2.5">
                    <Input
                      value={inlineLinkLabel}
                      onChange={(e) => setInlineLinkLabel(e.target.value)}
                      placeholder="Link text (e.g. Partner Onboarding)"
                      className="h-8 flex-1 min-w-[160px] border-[#d5d7da] bg-white text-xs"
                    />
                    <Input
                      value={inlineLinkUrl}
                      onChange={(e) => setInlineLinkUrl(e.target.value)}
                      placeholder="https://withquickpress.com/b2b"
                      className="h-8 flex-1 min-w-[200px] border-[#d5d7da] bg-white text-xs font-mono"
                    />
                    <Button
                      type="button"
                      size="sm"
                      onClick={handleInsertInlineLink}
                      className="h-8 bg-[#286cf0] hover:bg-[#1e58cc] text-white text-xs"
                    >
                      <Check className="size-3.5 mr-1" />
                      Insert into Body
                    </Button>
                  </div>
                ) : null}

                <Textarea
                  ref={contentRef}
                  rows={14}
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  placeholder="Write detailed paragraphs here. Use ## Headings, - Bullet items, and [Link Text](https://...) to embed live clickable links."
                  className="border-[#d5d7da] bg-white text-xs leading-relaxed"
                />
              </div>
            </PanelCard>

            {/* Structured Resource Links & CTA Buttons */}
            <PanelCard
              title="Attached Links & Call-To-Action"
              icon={<Link2 className="size-4" />}
              actions={
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setLinks((prev) => [...prev, { label: "", url: "" }])}
                  className="h-7 border-[#d5d7da] bg-white text-xs"
                >
                  <Plus className="size-3.5 mr-1" />
                  Add Reference Link
                </Button>
              }
            >
              <div className="space-y-4 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="font-medium text-[#171717] block mb-1">Primary CTA Button Text</label>
                    <Input
                      value={ctaText}
                      onChange={(e) => setCtaText(e.target.value)}
                      placeholder="e.g. Apply as Partner Store"
                      className="h-9 border-[#d5d7da] bg-white text-xs"
                    />
                  </div>
                  <div>
                    <label className="font-medium text-[#171717] block mb-1">Primary CTA URL</label>
                    <Input
                      value={ctaUrl}
                      onChange={(e) => setCtaUrl(e.target.value)}
                      placeholder="https://withquickpress.com/b2b or /partners"
                      className="h-9 border-[#d5d7da] bg-white text-xs font-mono"
                    />
                  </div>
                </div>

                {links.length > 0 ? (
                  <div className="space-y-2 pt-2 border-t border-[#e5e5e5]">
                    <div className="font-medium text-[#171717]">Additional Reference Links</div>
                    {links.map((item, idx) => (
                      <div key={idx} className="flex flex-wrap items-center gap-2">
                        <Input
                          value={item.label}
                          onChange={(e) => {
                            const copy = [...links];
                            copy[idx] = { ...copy[idx]!, label: e.target.value };
                            setLinks(copy);
                          }}
                          placeholder="Link label"
                          className="h-8 flex-1 min-w-[160px] border-[#d5d7da] bg-white text-xs"
                        />
                        <Input
                          value={item.url}
                          onChange={(e) => {
                            const copy = [...links];
                            copy[idx] = { ...copy[idx]!, url: e.target.value };
                            setLinks(copy);
                          }}
                          placeholder="https://..."
                          className="h-8 flex-1 min-w-[210px] border-[#d5d7da] bg-white text-xs font-mono"
                        />
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setLinks((prev) => prev.filter((_, i) => i !== idx))}
                          className="h-8 px-2 border-[#d5d7da] text-[#717680] hover:text-[#eb4137]"
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            </PanelCard>

            {/* Google Search SEO & Publishing Switches */}
            <PanelCard title="Search Engine Settings & Publishing" icon={<Globe className="size-4" />}>
              <div className="space-y-3 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="font-medium text-[#171717] block mb-1">
                      SEO Headline ({(seoTitle || title).length}/60)
                    </label>
                    <Input
                      value={seoTitle}
                      onChange={(e) => setSeoTitle(e.target.value)}
                      placeholder={title || "SEO title"}
                      className="h-9 border-[#d5d7da] bg-white text-xs"
                    />
                  </div>
                  <div>
                    <label className="font-medium text-[#171717] block mb-1">Display Priority</label>
                    <Input
                      type="number"
                      min={1}
                      value={priority}
                      onChange={(e) => setPriority(Number(e.target.value || 1))}
                      className="h-9 border-[#d5d7da] bg-white text-xs"
                    />
                  </div>
                </div>

                <div>
                  <label className="font-medium text-[#171717] block mb-1">
                    Meta Description ({(metaDescription || excerpt).length}/160)
                  </label>
                  <Textarea
                    rows={2}
                    value={metaDescription}
                    onChange={(e) => setMetaDescription(e.target.value)}
                    placeholder={excerpt || "Google search result summary"}
                    className="border-[#d5d7da] bg-white text-xs"
                  />
                </div>

                <div>
                  <label className="font-medium text-[#171717] block mb-1">Focus Keywords</label>
                  <Input
                    value={focusKeywords}
                    onChange={(e) => setFocusKeywords(e.target.value)}
                    placeholder="laundry marketplace India, OTP bag tagging, Kasganj dry cleaning"
                    className="h-9 border-[#d5d7da] bg-white text-xs font-mono"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3">
                  <label className="flex items-center gap-2 font-medium text-[#171717] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isActive}
                      onChange={(e) => setIsActive(e.target.checked)}
                      className="size-4 accent-[#286cf0]"
                    />
                    <span>Publish Live</span>
                  </label>
                  <label className="flex items-center gap-2 font-medium text-[#171717] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isSlider}
                      onChange={(e) => setIsSlider(e.target.checked)}
                      className="size-4 accent-[#286cf0]"
                    />
                    <span>Hero Slider Carousel</span>
                  </label>
                  <label className="flex items-center gap-2 font-medium text-[#171717] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isFeatured}
                      onChange={(e) => setIsFeatured(e.target.checked)}
                      className="size-4 accent-[#286cf0]"
                    />
                    <span>Featured Story</span>
                  </label>
                </div>
              </div>
            </PanelCard>
          </div>

          {/* RIGHT: Sticky Website Article Reader Preview */}
          <div className="xl:col-span-5 xl:sticky xl:top-20">
            <PanelCard title="Live Reader Preview">
              <div className="rounded-xl border border-[#DDE5ED] bg-white p-5 sm:p-6 space-y-5">
                <div className="flex items-center justify-between text-xs text-[#717680]">
                  <span className="inline-flex items-center gap-1 font-medium text-[#4B5563]">
                    <ArrowLeft className="size-3.5" />
                    All Stories
                  </span>
                  <span>
                    Home / <span className="font-semibold text-[#0C0C0C]">{category}</span>
                  </span>
                </div>

                <div>
                  <span className="inline-block rounded-full bg-[#E8F5EE] px-3 py-1 text-[11px] font-semibold text-[#048A4C]">
                    {category}
                  </span>
                  <h1 className="mt-3 text-2xl font-bold leading-tight tracking-tight text-[#0C0C0C]">
                    {title || "Your Story Headline Appears Here"}
                  </h1>
                  {excerpt ? (
                    <p className="mt-2 text-sm text-[#4B5563] leading-relaxed">{excerpt}</p>
                  ) : null}
                </div>

                <div className="flex items-center justify-between gap-3 py-3 border-y border-[#DDE5ED] text-xs">
                  <div>
                    <div className="font-bold text-[#0C0C0C]">{author || "QuickPress Team"}</div>
                    <div className="text-[#717680]">{authorRole}</div>
                  </div>
                  <div className="text-right text-[#717680]">
                    <div className="font-semibold text-[#0C0C0C]">{readTime || "4 min read"}</div>
                    <div>Today</div>
                  </div>
                </div>

                {coverImage ? (
                  <div className="w-full overflow-hidden rounded-2xl border border-[#DDE5ED] bg-white">
                    <img
                      src={coverImage}
                      alt={title || "Cover"}
                      className="w-full h-auto max-h-64 object-cover object-center block"
                    />
                  </div>
                ) : null}

                <ArticleRichPreview content={content} />

                {ctaUrl || links.some((l) => l.url.trim()) ? (
                  <div className="rounded-xl border border-[#DDE5ED] bg-[#F9FAFC] p-4 space-y-2.5">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-[#717680]">
                      Attached Links
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {ctaUrl ? (
                        <span className="inline-flex items-center gap-1 rounded-lg bg-[#05AC5F] px-3 py-1.5 text-xs font-semibold text-white">
                          {ctaText || "Open Link"}
                          <ArrowRight className="size-3" />
                        </span>
                      ) : null}
                      {links
                        .filter((l) => l.url.trim())
                        .map((lnk, idx) => (
                          <span
                            key={idx}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#DDE5ED] bg-white px-3 py-1.5 text-xs font-medium text-[#0C0C0C]"
                          >
                            {lnk.label || lnk.url}
                            <ArrowRight className="size-3 text-[#05AC5F]" />
                          </span>
                        ))}
                    </div>
                  </div>
                ) : null}
              </div>
            </PanelCard>
          </div>
        </div>
      </div>

      <ThumbnailCropDialog
        open={cropOpen}
        {...(coverImage ? { initialUrl: coverImage } : {})}
        defaultAspect="16:9"
        mediaKind="promotions_blog_cover"
        title="Crop Story Hero Thumbnail"
        onClose={() => setCropOpen(false)}
        onCropped={(url) => setCoverImage(url)}
      />
    </AdminShell>
  );
}


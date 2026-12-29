import React, { useState, useEffect } from "react";
import { motion } from "framer-motion";
import {
  ArrowLeft,
  ArrowRight,
  Search,
  ChevronLeft,
  ChevronRight,
  Play,
  Copy,
  CheckCircle2,
  Share2,
  RefreshCw,
} from "lucide-react";
import { PageType, ModalType, BlogPost } from "@/types";
import { apiUrl } from "@/utils/api";
import { applyHeadSeo } from "@/utils/seo";

const SITE_ORIGIN = "https://withquickpress.com";

function getEmbedVideoUrl(rawUrl: string): string {
  const url = rawUrl.trim();
  if (url.includes("watch?v=")) {
    return url.replace("watch?v=", "embed/").split("&")[0];
  }
  if (url.includes("youtu.be/")) {
    const id = url.split("youtu.be/")[1]?.split("?")[0];
    if (id) return `https://www.youtube.com/embed/${id}`;
  }
  return url;
}

function renderInlineRichText(text: string): React.ReactNode[] {
  const tokens: React.ReactNode[] = [];
  const pattern = /\[([^\]]+)\]\((https?:\/\/[^)\s]+|\/[^)\s]+)\)|\*\*([^*]+)\*\*/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIdx) {
      tokens.push(text.slice(lastIdx, match.index));
    }
    if (match[1] && match[2]) {
      const href = match[2];
      const isExternal = /^https?:\/\//i.test(href);
      tokens.push(
        <a
          key={`lnk-${keyIdx++}`}
          href={href}
          target={isExternal ? "_blank" : undefined}
          rel={isExternal ? "noopener noreferrer" : undefined}
          className="text-[#048A4C] font-semibold underline decoration-[#05AC5F]/50 underline-offset-4 hover:text-[#05AC5F] transition-colors"
        >
          {match[1]}
        </a>
      );
    } else if (match[3]) {
      tokens.push(
        <strong key={`bld-${keyIdx++}`} className="font-bold text-[#0C0C0C]">
          {match[3]}
        </strong>
      );
    }
    lastIdx = pattern.lastIndex;
  }
  if (lastIdx < text.length) {
    tokens.push(text.slice(lastIdx));
  }
  return tokens.length > 0 ? tokens : [text];
}

function renderFormattedArticleBlocks(content: string) {
  return content
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter(Boolean)
    .map((block, idx) => {
      if (block.startsWith("### ")) {
        return (
          <h3 key={idx} className="font-accent text-xl font-bold text-[#0C0C0C] pt-3 tracking-tight">
            {renderInlineRichText(block.slice(4).trim())}
          </h3>
        );
      }
      if (block.startsWith("## ") || block.startsWith("# ")) {
        const headingText = block.startsWith("## ") ? block.slice(3).trim() : block.slice(2).trim();
        return (
          <h2 key={idx} className="text-2xl font-bold text-[#0C0C0C] pt-4 tracking-tight">
            {renderInlineRichText(headingText)}
          </h2>
        );
      }
      const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
      if (lines.length > 0 && lines.every((l) => l.startsWith("- ") || l.startsWith("* "))) {
        return (
          <ul key={idx} className="list-disc pl-6 space-y-1.5 text-[#333333] text-base leading-relaxed">
            {lines.map((ln, lIdx) => (
              <li key={lIdx}>{renderInlineRichText(ln.slice(2).trim())}</li>
            ))}
          </ul>
        );
      }
      return (
        <p key={idx} className="text-base sm:text-[17px] text-[#333333] leading-relaxed whitespace-pre-line">
          {block.split("\n").map((line, lIdx, arr) => (
            <React.Fragment key={lIdx}>
              {renderInlineRichText(line)}
              {lIdx < arr.length - 1 ? <br /> : null}
            </React.Fragment>
          ))}
        </p>
      );
    });
}

export function BlogPage({
  initialSlug = "",
  onSlugChange,
  onNavigate,
  onOpenModal,
}: {
  initialSlug?: string;
  onSlugChange?: (slug: string) => void;
  onNavigate: (page: PageType) => void;
  onOpenModal: (type: ModalType) => void;
}) {
  const [blogs, setBlogs] = useState<BlogPost[]>([]);
  const [isLoadingBlogs, setIsLoadingBlogs] = useState<boolean>(true);
  const [blogsLoadError, setBlogsLoadError] = useState<boolean>(false);
  const [selectedCategory, setSelectedCategory] = useState<string>("All");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [activeSliderIndex, setActiveSliderIndex] = useState<number>(0);
  const [readingBlog, setReadingBlog] = useState<BlogPost | null>(null);
  const [isLoadingDetail, setIsLoadingDetail] = useState<boolean>(false);
  const [copiedLink, setCopiedLink] = useState<boolean>(false);

  const fetchBlogsList = async () => {
    setIsLoadingBlogs(true);
    setBlogsLoadError(false);
    try {
      const res = await fetch(apiUrl("/api/promotions/blogs"));
      if (!res.ok) throw new Error("Failed to fetch blogs");
      const data = await res.json();
      setBlogs(Array.isArray(data) ? data : []);
    } catch {
      setBlogsLoadError(true);
      setBlogs([]);
    } finally {
      setIsLoadingBlogs(false);
    }
  };

  useEffect(() => {
    fetchBlogsList();
  }, []);

  const openArticle = (blog: BlogPost) => {
    const targetSlug = blog.slug || blog.id || blog._id || "";
    setReadingBlog(blog);
    onSlugChange?.(targetSlug);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const closeArticle = () => {
    setReadingBlog(null);
    onSlugChange?.("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  // Sync deep-linked slug & fetch single post live from backend if not already in list
  useEffect(() => {
    if (!initialSlug) {
      setReadingBlog(null);
      return;
    }
    const clean = initialSlug.trim().toLowerCase();
    const found = blogs.find(
      (b) =>
        (b.slug || "").toLowerCase() === clean ||
        (b.id || "").toLowerCase() === clean ||
        (b._id || "").toLowerCase() === clean
    );
    if (found) {
      setReadingBlog(found);
      return;
    }
    setIsLoadingDetail(true);
    fetch(apiUrl(`/api/promotions/blogs/${encodeURIComponent(initialSlug)}`))
      .then((res) => (res.ok ? res.json() : null))
      .then((post: BlogPost | null) => {
        if (post && post.title) {
          setReadingBlog(post);
        }
      })
      .catch(() => {})
      .finally(() => setIsLoadingDetail(false));
  }, [initialSlug, blogs]);

  // Apply Google SEO Meta + BlogPosting JSON-LD
  useEffect(() => {
    if (readingBlog) {
      const slug = readingBlog.slug || readingBlog.id;
      const canonicalPath = `/blog/${slug}`;
      const articleUrl = `${SITE_ORIGIN}${canonicalPath}`;
      const seoTitle = readingBlog.seoTitle?.trim() || `${readingBlog.title} | QuickPress Blog`;
      const metaDesc =
        readingBlog.metaDescription?.trim() ||
        readingBlog.excerpt?.trim() ||
        (readingBlog.content || "").slice(0, 160);

      applyHeadSeo({
        title: seoTitle,
        description: metaDesc,
        canonicalPath,
        keywords: readingBlog.focusKeywords,
        ogType: "article",
        ogImage: readingBlog.coverImage || `${SITE_ORIGIN}/og-image.jpg`,
        publishedTime: readingBlog.createdAt,
        modifiedTime: readingBlog.updatedAt || readingBlog.createdAt,
        section: readingBlog.category,
        jsonLd: [
          {
            "@context": "https://schema.org",
            "@type": "BlogPosting",
            mainEntityOfPage: { "@type": "WebPage", "@id": articleUrl },
            headline: readingBlog.title,
            description: metaDesc,
            image: [readingBlog.coverImage || `${SITE_ORIGIN}/og-image.jpg`],
            articleSection: readingBlog.category,
            ...(readingBlog.focusKeywords?.trim() ? { keywords: readingBlog.focusKeywords.trim() } : {}),
            author: {
              "@type": "Person",
              name: readingBlog.author || "QuickPress Team",
              jobTitle: readingBlog.authorRole || "QuickPress",
            },
            publisher: {
              "@type": "Organization",
              name: "QuickPress",
              url: SITE_ORIGIN,
              logo: { "@type": "ImageObject", url: `${SITE_ORIGIN}/quickpress-logo.png` },
            },
            datePublished: readingBlog.createdAt,
            dateModified: readingBlog.updatedAt || readingBlog.createdAt,
          },
          {
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            itemListElement: [
              { "@type": "ListItem", position: 1, name: "Home", item: `${SITE_ORIGIN}/` },
              { "@type": "ListItem", position: 2, name: "Blog", item: `${SITE_ORIGIN}/blog` },
              { "@type": "ListItem", position: 3, name: readingBlog.title, item: articleUrl },
            ],
          },
        ],
      });
    } else {
      applyHeadSeo({
        title: "QuickPress Blog — Laundry Care Tips, Partner Stories & Product Updates",
        description:
          "Read practical QuickPress stories on fabric care, local laundry partner empowerment, and quick doorstep delivery in India.",
        canonicalPath: "/blog",
        ogType: "website",
        jsonLd: {
          "@context": "https://schema.org",
          "@type": "Blog",
          name: "QuickPress Blog",
          url: `${SITE_ORIGIN}/blog`,
          publisher: {
            "@type": "Organization",
            name: "QuickPress",
            url: SITE_ORIGIN,
          },
        },
      });
    }
  }, [readingBlog]);

  const sliderBlogs = blogs.filter((b) => b.isSlider);
  const featuredCandidates = sliderBlogs.length > 0 ? sliderBlogs : blogs.slice(0, 3);
  const activeSlide = featuredCandidates[activeSliderIndex] || featuredCandidates[0];

  useEffect(() => {
    if (featuredCandidates.length <= 1) return;
    const interval = setInterval(() => {
      setActiveSliderIndex((prev) => (prev + 1) % featuredCandidates.length);
    }, 6000);
    return () => clearInterval(interval);
  }, [featuredCandidates.length]);

  const categories = Array.from(
    new Set([
      "All",
      "Company News",
      "Fabric Care",
      "Partner Stories",
      "Technology",
      "Sustainability",
      ...blogs.map((b) => (b.category || "").trim()).filter(Boolean),
    ])
  );

  const filteredBlogs = blogs.filter((b) => {
    const matchesCat =
      selectedCategory === "All" ||
      (b.category || "").toLowerCase() === selectedCategory.toLowerCase();
    const q = searchQuery.trim().toLowerCase();
    const matchesSearch =
      !q ||
      (b.title || "").toLowerCase().includes(q) ||
      (b.excerpt || "").toLowerCase().includes(q) ||
      (b.category || "").toLowerCase().includes(q) ||
      (b.author || "").toLowerCase().includes(q);
    return matchesCat && matchesSearch;
  });

  if (isLoadingDetail && !readingBlog) {
    return (
      <div className="pt-12 pb-24 w-full max-w-[1400px] mx-auto px-4 sm:px-8 lg:px-12 space-y-6 bg-white">
        <div className="h-8 w-40 rounded-xl bg-[#F4F7F9] animate-pulse" />
        <div className="h-14 w-3/4 rounded-2xl bg-[#F4F7F9] animate-pulse" />
        <div className="h-96 w-full rounded-3xl bg-[#F4F7F9] animate-pulse" />
      </div>
    );
  }

  // ─── Full Article Reader View ─────────────────────────────────────────────
  if (readingBlog) {
    const shareUrl = `${SITE_ORIGIN}/blog/${readingBlog.slug || readingBlog.id}`;
    const relatedPosts = blogs
      .filter((b) => (b.slug || b.id) !== (readingBlog.slug || readingBlog.id))
      .slice(0, 3);

    return (
      <div className="pt-5 sm:pt-10 pb-16 sm:pb-20 bg-white text-[#0C0C0C] font-sans overflow-x-clip">
        <article className="w-full max-w-[1400px] mx-auto px-4 sm:px-8 lg:px-12 space-y-8 text-left">
          {/* Top Bar */}
          <nav aria-label="Breadcrumb" className="flex flex-wrap items-center justify-between gap-3 text-xs">
            <button
              type="button"
              onClick={closeArticle}
              className="inline-flex items-center gap-2 font-semibold text-[#4B5563] hover:text-[#05AC5F] transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>All Stories</span>
            </button>
            <div className="flex items-center gap-2 text-[#666666]">
              <button
                type="button"
                onClick={() => onNavigate("home")}
                className="hover:text-[#0C0C0C] cursor-pointer"
              >
                Home
              </button>
              <span>/</span>
              <span className="text-[#0C0C0C] font-semibold">{readingBlog.category || "Blog"}</span>
            </div>
          </nav>

          {/* Article Header */}
          <header className="space-y-4">
            <span className="inline-block px-3 py-1 rounded-full bg-[#E8F5EE] text-[#048A4C] font-bold text-xs">
              {readingBlog.category || "Article"}
            </span>
            <h1 className="text-3xl sm:text-5xl font-bold tracking-[-0.03em] text-[#0C0C0C] leading-[1.1]">
              {readingBlog.title}
            </h1>
            {readingBlog.excerpt && (
              <p className="text-base sm:text-xl text-[#4B5563] leading-relaxed">
                {readingBlog.excerpt}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-4 py-4 border-y border-[#DDE5ED] text-xs">
              <div>
                <div className="font-bold text-[#0C0C0C]">{readingBlog.author || "QuickPress Team"}</div>
                {readingBlog.authorRole && (
                  <div className="text-[#666666] mt-0.5">{readingBlog.authorRole}</div>
                )}
              </div>
              <div className="text-right text-[#666666]">
                {readingBlog.readTime && <div className="font-semibold text-[#0C0C0C]">{readingBlog.readTime}</div>}
                {readingBlog.createdAt && (
                  <time dateTime={readingBlog.createdAt}>
                    {new Date(readingBlog.createdAt).toLocaleDateString("en-IN", {
                      month: "long",
                      day: "numeric",
                      year: "numeric",
                    })}
                  </time>
                )}
              </div>
            </div>
          </header>

          {/* Cover Image */}
          {readingBlog.coverImage && (
            <div className="w-full rounded-2xl sm:rounded-3xl overflow-hidden border border-[#DDE5ED] bg-white">
              <img
                src={readingBlog.coverImage}
                alt={readingBlog.title}
                className="w-full h-auto max-h-[640px] object-cover object-center block"
              />
            </div>
          )}

          {/* Optional Video Story */}
          {readingBlog.videoUrl && (
            <div className="p-4 rounded-2xl bg-[#F9FAFC] border border-[#DDE5ED] space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-bold text-[#0C0C0C]">
                <Play className="w-4 h-4 text-[#05AC5F]" />
                <span>Featured Video</span>
              </div>
              <div className="aspect-video w-full rounded-xl overflow-hidden bg-white border border-[#DDE5ED]">
                <iframe
                  src={getEmbedVideoUrl(readingBlog.videoUrl)}
                  title={readingBlog.title}
                  className="w-full h-full"
                  allowFullScreen
                />
              </div>
            </div>
          )}

          {/* Article Body */}
          <div className="space-y-5">
            {renderFormattedArticleBlocks(readingBlog.content || readingBlog.excerpt || "")}
          </div>

          {/* Attached Reference Links & Custom Action CTA */}
          {((readingBlog.links && readingBlog.links.length > 0) || readingBlog.ctaUrl) && (
            <div className="rounded-2xl border border-[#DDE5ED] bg-[#F9FAFC] p-5 space-y-3">
              <div className="text-xs font-bold uppercase tracking-wider text-[#666666]">
                Links &amp; Related Actions
              </div>
              <div className="flex flex-wrap gap-2.5">
                {readingBlog.ctaUrl && (
                  <a
                    href={readingBlog.ctaUrl}
                    target={readingBlog.ctaUrl.startsWith("http") ? "_blank" : undefined}
                    rel={readingBlog.ctaUrl.startsWith("http") ? "noopener noreferrer" : undefined}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] px-4 py-2 text-xs font-bold text-white transition-colors"
                  >
                    <span>{readingBlog.ctaText || "Open Link"}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </a>
                )}
                {(readingBlog.links || [])
                  .filter((lnk) => lnk && lnk.url)
                  .map((lnk, lIdx) => (
                    <a
                      key={`${lnk.url}-${lIdx}`}
                      href={lnk.url}
                      target={lnk.url.startsWith("http") ? "_blank" : undefined}
                      rel={lnk.url.startsWith("http") ? "noopener noreferrer" : undefined}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#DDE5ED] bg-white hover:border-[#05AC5F] px-3.5 py-2 text-xs font-semibold text-[#0C0C0C] transition-colors"
                    >
                      <span>{lnk.label || lnk.url}</span>
                      <ArrowRight className="w-3 h-3 text-[#05AC5F]" />
                    </a>
                  ))}
              </div>
            </div>
          )}

          {/* Share Bar */}
          <div className="pt-6 border-t border-[#DDE5ED] flex flex-wrap items-center justify-between gap-4">
            <div className="inline-flex items-center gap-2 text-xs font-bold text-[#666666]">
              <Share2 className="w-4 h-4 text-[#05AC5F]" />
              <span>Share this post</span>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <a
                href={`https://wa.me/?text=${encodeURIComponent(`${readingBlog.title} — ${shareUrl}`)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3.5 py-2 rounded-xl bg-[#F9FAFC] border border-[#DDE5ED] hover:border-[#05AC5F] text-[#0C0C0C] font-semibold transition-colors"
              >
                WhatsApp
              </a>
              <a
                href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(readingBlog.title)}&url=${encodeURIComponent(shareUrl)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3.5 py-2 rounded-xl bg-[#F9FAFC] border border-[#DDE5ED] hover:border-[#05AC5F] text-[#0C0C0C] font-semibold transition-colors"
              >
                X
              </a>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(shareUrl).then(() => {
                    setCopiedLink(true);
                    setTimeout(() => setCopiedLink(false), 2000);
                  });
                }}
                className="px-3.5 py-2 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] text-white font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                {copiedLink ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedLink ? "Copied" : "Copy Link"}</span>
              </button>
            </div>
          </div>

          {/* CTA Strip */}
          <div
            className="rounded-3xl p-6 sm:p-8 border border-[#BFE3CE] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4"
            style={{ background: "linear-gradient(135deg, #E8F5EE 0%, #D2EDE0 100%)" }}
          >
            <div>
              <h2 className="text-lg sm:text-xl font-bold text-[#0C0C0C]">
                Need laundry picked up today?
              </h2>
              <p className="text-xs sm:text-sm text-[#1C1C1C] mt-1">
                15-minute doorstep pickup, OTP bag tagging, and 24-hour standard delivery.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onOpenModal("booking")}
              className="px-5 py-3 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] text-white font-bold text-xs inline-flex items-center gap-2 shrink-0 cursor-pointer transition-colors"
            >
              <span>Book Pickup</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Related Stories */}
          {relatedPosts.length > 0 && (
            <section className="pt-8 border-t border-[#DDE5ED] space-y-5">
              <h2 className="text-xl font-bold text-[#0C0C0C]">More from QuickPress Blog</h2>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                {relatedPosts.map((rel) => (
                  <a
                    key={rel.id || rel.slug}
                    href={`/blog/${rel.slug}`}
                    onClick={(e) => {
                      if (!e.metaKey && !e.ctrlKey) {
                        e.preventDefault();
                        openArticle(rel);
                      }
                    }}
                    className="rounded-2xl border border-[#DDE5ED] hover:border-[#05AC5F] bg-[#F9FAFC] hover:bg-white p-5 space-y-2 transition-colors block"
                  >
                    <span className="text-[11px] font-bold text-[#048A4C] block">
                      {rel.category}
                    </span>
                    <h3 className="font-accent text-base font-bold text-[#0C0C0C] line-clamp-2">
                      {rel.title}
                    </h3>
                    <p className="text-xs text-[#4B5563] line-clamp-2">{rel.excerpt}</p>
                  </a>
                ))}
              </div>
            </section>
          )}
        </article>
      </div>
    );
  }

  // ─── Blog Index View ──────────────────────────────────────────────────────
  return (
    <div className="pt-5 sm:pt-10 pb-16 sm:pb-20 bg-white text-[#0C0C0C] font-sans overflow-x-clip">
      {/* Subtle inline back navigation */}
      <div className="w-full max-w-[1400px] mx-auto px-4 sm:px-8 lg:px-12 pb-4 flex items-center justify-between">
        <button
          type="button"
          onClick={() => onNavigate("home")}
          className="inline-flex items-center gap-2 text-xs font-semibold text-[#4B5563] hover:text-[#05AC5F] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to QuickPress</span>
        </button>
        <span className="text-[11px] font-semibold text-[#666666]">
          QuickPress Blog
        </span>
      </div>

      {/* ─── 1. Clean Editorial Header (No Badge, No Glow) ────────────────────── */}
      <section className="w-full max-w-[1400px] mx-auto px-4 sm:px-8 lg:px-12 pt-4 pb-10 text-center space-y-4">
        <span className="text-xs font-bold tracking-[0.2em] uppercase text-[#048A4C] block">
          QUICKPRESS JOURNAL
        </span>
        <motion.h1
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
          className="text-4xl sm:text-6xl font-bold tracking-[-0.04em] leading-[1.06] text-[#0C0C0C]"
        >
          Stories, fabric care &amp;{" "}
          <span className="text-[#05AC5F]">product updates.</span>
        </motion.h1>
        <p className="text-base sm:text-lg text-[#4B5563] max-w-2xl mx-auto leading-relaxed">
          Practical guides on cloth care, local partner stories from Kasganj and beyond, and QuickPress updates.
        </p>
      </section>

      {/* ─── 2. Featured Story Carousel (Live CMS Backed) ───────────────────── */}
      {activeSlide && (
        <section className="w-full max-w-[1400px] mx-auto px-4 sm:px-8 lg:px-12 pb-12">
          <div className="relative rounded-3xl overflow-hidden border border-[#DDE5ED] bg-[#F9FAFC]">
            <div className="relative h-[340px] sm:h-[440px] w-full overflow-hidden">
              {activeSlide.coverImage ? (
                <img
                  src={activeSlide.coverImage}
                  alt={activeSlide.title}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full bg-[#E8F5EE]" />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/45 to-black/10" />

              {featuredCandidates.length > 1 && (
                <div className="absolute top-5 right-5 flex items-center gap-2 z-20">
                  <button
                    type="button"
                    onClick={() =>
                      setActiveSliderIndex(
                        (prev) => (prev - 1 + featuredCandidates.length) % featuredCandidates.length
                      )
                    }
                    className="w-9 h-9 rounded-full bg-white/90 hover:bg-white text-[#0C0C0C] flex items-center justify-center transition-colors cursor-pointer"
                    aria-label="Previous featured story"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setActiveSliderIndex((prev) => (prev + 1) % featuredCandidates.length)
                    }
                    className="w-9 h-9 rounded-full bg-white/90 hover:bg-white text-[#0C0C0C] flex items-center justify-center transition-colors cursor-pointer"
                    aria-label="Next featured story"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              )}

              <div className="absolute bottom-0 left-0 right-0 p-6 sm:p-10 z-10 space-y-3.5 max-w-3xl text-left">
                <div className="flex flex-wrap items-center gap-2.5 text-xs">
                  <span className="px-3 py-1 rounded-full bg-[#05AC5F] text-white font-bold">
                    {activeSlide.category}
                  </span>
                  {activeSlide.readTime && (
                    <span className="text-white/85 font-medium">{activeSlide.readTime}</span>
                  )}
                </div>

                <h2 className="text-2xl sm:text-4xl font-bold text-white tracking-tight leading-tight">
                  {activeSlide.title}
                </h2>

                {activeSlide.excerpt && (
                  <p className="text-xs sm:text-sm text-white/85 line-clamp-2 leading-relaxed">
                    {activeSlide.excerpt}
                  </p>
                )}

                <div className="pt-1 flex flex-wrap items-center justify-between gap-4">
                  <div className="text-xs text-white/85">
                    <span className="font-bold text-white">{activeSlide.author}</span>
                    {activeSlide.authorRole ? ` • ${activeSlide.authorRole}` : ""}
                  </div>

                  <a
                    href={`/blog/${activeSlide.slug}`}
                    onClick={(e) => {
                      if (!e.metaKey && !e.ctrlKey) {
                        e.preventDefault();
                        openArticle(activeSlide);
                      }
                    }}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-white hover:bg-[#F9FAFC] text-[#0C0C0C] font-bold text-xs transition-colors cursor-pointer"
                  >
                    <span>Read Story</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* ─── 3. Category Tabs, Search & Article Grid ─────────────────────────── */}
      <section className="w-full max-w-[1400px] mx-auto px-4 sm:px-8 lg:px-12 space-y-8">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-[#DDE5ED]">
          <div className="flex flex-wrap items-center gap-2">
            {categories.map((cat) => {
              const active = selectedCategory.toLowerCase() === cat.toLowerCase();
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                    active
                      ? "bg-[#05AC5F] text-white border-[#05AC5F]"
                      : "bg-[#F9FAFC] text-[#333333] border-[#DDE5ED] hover:border-[#05AC5F]"
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>

          <div className="relative w-full lg:w-72">
            <Search className="w-4 h-4 text-[#666666] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search articles or care tips..."
              className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-[#DDE5ED] focus:border-[#05AC5F] focus:outline-none text-sm text-[#0C0C0C] bg-[#F9FAFC] focus:bg-white transition-colors"
            />
          </div>
        </div>

        {isLoadingBlogs ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-80 rounded-3xl border border-[#DDE5ED] bg-[#F9FAFC] animate-pulse" />
            ))}
          </div>
        ) : blogsLoadError ? (
          <div className="rounded-3xl bg-[#FFFDFD] border border-rose-200 p-10 text-center space-y-4">
            <p className="text-sm font-semibold text-rose-700">
              Could not load blog posts right now.
            </p>
            <button
              type="button"
              onClick={fetchBlogsList}
              className="px-5 py-2.5 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Retry</span>
            </button>
          </div>
        ) : blogs.length === 0 ? (
          <div className="rounded-3xl border border-[#DDE5ED] bg-[#F9FAFC] py-16 px-6 text-center space-y-3">
            <h3 className="text-xl font-bold text-[#0C0C0C]">Stories coming soon</h3>
            <p className="text-sm text-[#4B5563] max-w-md mx-auto">
              Fresh guides on cloth care, partner stories, and QuickPress product updates will appear here automatically once published.
            </p>
          </div>
        ) : filteredBlogs.length === 0 ? (
          <div className="rounded-3xl border border-[#DDE5ED] bg-[#F9FAFC] py-14 px-6 text-center space-y-4">
            <h3 className="text-xl font-bold text-[#0C0C0C]">No matching articles found</h3>
            <p className="text-sm text-[#4B5563]">
              Try clearing your search keyword or choosing a different category.
            </p>
            <button
              type="button"
              onClick={() => {
                setSelectedCategory("All");
                setSearchQuery("");
              }}
              className="px-5 py-2.5 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] text-white text-xs font-bold cursor-pointer transition-colors"
            >
              Reset Filters
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 text-left">
            {filteredBlogs.map((blog) => (
              <article
                key={blog.id || blog._id || blog.slug}
                onClick={() => openArticle(blog)}
                className="group rounded-3xl border border-[#DDE5ED] hover:border-[#05AC5F] bg-white overflow-hidden transition-colors cursor-pointer flex flex-col justify-between"
              >
                <div>
                  <div className="relative aspect-[16/10] w-full overflow-hidden bg-[#F4F7F9]">
                    {blog.coverImage ? (
                      <img
                        src={blog.coverImage}
                        alt={blog.title}
                        className="w-full h-full object-cover group-hover:scale-103 transition-transform duration-500"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center bg-[#E8F5EE] text-xs font-bold text-[#048A4C]">
                        QuickPress Journal
                      </div>
                    )}
                    <div className="absolute top-3.5 left-3.5 flex items-center gap-2">
                      <span className="px-3 py-1 rounded-full bg-white/95 text-[#0C0C0C] font-bold text-[11px] border border-[#DDE5ED]">
                        {blog.category || "Article"}
                      </span>
                      {blog.videoUrl && (
                        <span className="w-7 h-7 rounded-full bg-[#0C0C0C] text-white flex items-center justify-center">
                          <Play className="w-3 h-3 fill-current" />
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="p-6 space-y-2.5">
                    <div className="flex items-center justify-between text-[11px] font-medium text-[#666666]">
                      <span>{blog.readTime || "3 min read"}</span>
                      {blog.createdAt && (
                        <span>
                          {new Date(blog.createdAt).toLocaleDateString("en-IN", {
                            month: "short",
                            day: "numeric",
                            year: "numeric",
                          })}
                        </span>
                      )}
                    </div>

                    <h3 className="font-accent text-lg font-bold text-[#0C0C0C] group-hover:text-[#048A4C] transition-colors leading-snug">
                      <a
                        href={`/blog/${blog.slug}`}
                        onClick={(e) => {
                          if (!e.metaKey && !e.ctrlKey) {
                            e.preventDefault();
                            e.stopPropagation();
                            openArticle(blog);
                          }
                        }}
                      >
                        {blog.title}
                      </a>
                    </h3>

                    <p className="text-sm text-[#4B5563] line-clamp-3 leading-relaxed">
                      {blog.excerpt}
                    </p>
                  </div>
                </div>

                <div className="px-6 py-4 border-t border-[#F4F7F9] flex items-center justify-between text-xs">
                  <div>
                    <div className="font-bold text-[#0C0C0C]">{blog.author || "QuickPress Team"}</div>
                    {blog.authorRole && (
                      <div className="text-[11px] text-[#666666]">{blog.authorRole}</div>
                    )}
                  </div>
                  <ArrowRight className="w-4 h-4 text-[#05AC5F] group-hover:translate-x-0.5 transition-transform" />
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

import React, { useState, useEffect } from "react";
import { PageType, ModalType, BlogPost } from "@/types";
import { apiUrl } from "@/utils/api";
import { applyHeadSeo } from "@/utils/seo";

const SITE_ORIGIN = "https://withquickpress.com";

function renderFormattedArticleBlocks(content: string) {
  return content
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter(Boolean)
    .map((block, idx) => {
      if (block.startsWith("### ")) {
        return (
          <h3 key={idx} className="text-xl font-black text-black pt-3 tracking-tight">
            {block.slice(4).trim()}
          </h3>
        );
      }
      if (block.startsWith("## ") || block.startsWith("# ")) {
        const headingText = block.startsWith("## ") ? block.slice(3).trim() : block.slice(2).trim();
        return (
          <h2 key={idx} className="text-2xl font-black text-black pt-4 tracking-tight">
            {headingText}
          </h2>
        );
      }
      const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
      if (lines.length > 0 && lines.every((l) => l.startsWith("- ") || l.startsWith("* "))) {
        return (
          <ul key={idx} className="list-disc pl-6 space-y-1.5 text-zinc-800">
            {lines.map((ln, lIdx) => (
              <li key={lIdx}>{ln.slice(2).trim()}</li>
            ))}
          </ul>
        );
      }
      return (
        <p key={idx} className="text-base sm:text-[17px] text-zinc-800 leading-relaxed whitespace-pre-line">
          {block}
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
  const [selectedCategory, setSelectedCategory] = useState<string>("All");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [activeSliderIndex, setActiveSliderIndex] = useState<number>(0);
  const [readingBlog, setReadingBlog] = useState<BlogPost | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const openArticle = (blog: BlogPost) => {
    setReadingBlog(blog);
    onSlugChange?.(blog.slug || blog.id);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const closeArticle = () => {
    setReadingBlog(null);
    onSlugChange?.("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  // Sync URL slug changes (deep-links + browser Back/Forward)
  useEffect(() => {
    if (!initialSlug) {
      setReadingBlog(null);
      return;
    }
    const found = blogs.find((b) => b.slug === initialSlug || b.id === initialSlug || b._id === initialSlug);
    if (found) {
      setReadingBlog(found);
      return;
    }
    // Try direct backend slug lookup for freshly published posts
    fetch(apiUrl(`/api/promotions/blogs/${encodeURIComponent(initialSlug)}`))
      .then((res) => (res.ok ? res.json() : null))
      .then((post: BlogPost | null) => {
        if (post && post.title) {
          setReadingBlog(post);
        }
      })
      .catch(() => {});
  }, [initialSlug, blogs]);

  // Update <head> SEO Meta Tags + Canonical + BlogPosting JSON-LD for Google Search
  useEffect(() => {
    if (readingBlog) {
      const slug = readingBlog.slug || readingBlog.id;
      const canonicalPath = `/blog/${slug}`;
      const articleUrl = `${SITE_ORIGIN}${canonicalPath}`;
      const seoTitle = readingBlog.seoTitle?.trim() || `${readingBlog.title} | QuickPress Blog`;
      const metaDesc =
        readingBlog.metaDescription?.trim() ||
        readingBlog.excerpt?.trim() ||
        readingBlog.content.slice(0, 160);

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
              name: readingBlog.author || "QuickPress Editorial Team",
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
        title: "QuickPress Blog & Stories — Laundry Tech, Fabric Care & Founder Insights",
        description:
          "Read QuickPress stories on on-demand laundry, fabric restoration science, hyperlocal dispatch, and partner stories across India.",
        canonicalPath: "/blog",
        ogType: "website",
        jsonLd: {
          "@context": "https://schema.org",
          "@type": "Blog",
          name: "QuickPress Blog & Stories",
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

  // Fetch live blogs from Backend API
  useEffect(() => {
    setIsLoadingBlogs(true);
    fetch(apiUrl("/api/promotions/blogs"))
      .then((res) => {
        if (res.ok) return res.json();
        throw new Error("API fetch error");
      })
      .then((data) => {
        if (Array.isArray(data)) {
          setBlogs(data);
        }
      })
      .catch(() => {
        setBlogs([]);
      })
      .finally(() => {
        setIsLoadingBlogs(false);
      });
  }, []);

  // Slider items: blogs with isSlider === true
  const sliderBlogs = blogs.filter((b) => b.isSlider) || blogs.slice(0, 3);

  // Auto-advance slider every 6 seconds
  useEffect(() => {
    if (sliderBlogs.length <= 1) return;
    const interval = setInterval(() => {
      setActiveSliderIndex((prev) => (prev + 1) % sliderBlogs.length);
    }, 6000);
    return () => clearInterval(interval);
  }, [sliderBlogs.length]);

  const categories = ["All", "Company News", "Fabric Care", "Partner Stories", "Technology", "Sustainability"];

  const filteredBlogs = blogs.filter((b) => {
    const matchesCat = selectedCategory === "All" || b.category.toLowerCase() === selectedCategory.toLowerCase();
    const matchesSearch =
      !searchQuery.trim() ||
      b.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      b.excerpt.toLowerCase().includes(searchQuery.toLowerCase()) ||
      b.category.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesCat && matchesSearch;
  });

  const activeSlide = sliderBlogs[activeSliderIndex] || sliderBlogs[0];

  if (readingBlog) {
    const shareUrl = `${SITE_ORIGIN}/blog/${readingBlog.slug || readingBlog.id}`;
    const relatedPosts = blogs
      .filter((b) => (b.slug || b.id) !== (readingBlog.slug || readingBlog.id))
      .slice(0, 3);

    return (
      <div className="pt-24 pb-24 bg-white text-zinc-950 font-sans selection:bg-[#22c55e] selection:text-black">
        <article className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
          {/* Breadcrumb Navigation */}
          <nav aria-label="Breadcrumb" className="flex flex-wrap items-center justify-between gap-3 text-xs font-mono text-zinc-500">
            <div className="flex items-center gap-2 flex-wrap">
              <a
                href="/"
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate("home");
                }}
                className="hover:text-black font-bold"
              >
                Home
              </a>
              <span>/</span>
              <a
                href="/blog"
                onClick={(e) => {
                  e.preventDefault();
                  closeArticle();
                }}
                className="hover:text-black font-bold"
              >
                Blog
              </a>
              <span>/</span>
              <span className="text-zinc-900 font-bold truncate max-w-[240px] sm:max-w-none">
                {readingBlog.category}
              </span>
            </div>
            <button
              type="button"
              onClick={closeArticle}
              className="px-3.5 py-1.5 rounded-xl border border-zinc-300 hover:border-black text-zinc-800 font-bold transition cursor-pointer"
            >
              ← All Stories
            </button>
          </nav>

          {/* Header */}
          <header className="space-y-4">
            <span className="inline-block px-3.5 py-1 rounded-full bg-[#22c55e] text-black font-mono font-black text-xs uppercase tracking-wider">
              {readingBlog.category}
            </span>
            <h1 className="text-3xl sm:text-5xl font-black text-black tracking-tight leading-tight">
              {readingBlog.title}
            </h1>
            {readingBlog.excerpt && (
              <p className="text-base sm:text-xl text-zinc-600 font-medium leading-relaxed">
                {readingBlog.excerpt}
              </p>
            )}
            <div className="flex flex-wrap items-center justify-between gap-4 pt-3 pb-4 border-y border-zinc-200 text-xs font-mono">
              <div>
                <div className="font-black text-black">{readingBlog.author}</div>
                <div className="text-zinc-500">{readingBlog.authorRole}</div>
              </div>
              <div className="text-right text-zinc-500">
                <div>{readingBlog.readTime}</div>
                <time dateTime={readingBlog.createdAt}>
                  {new Date(readingBlog.createdAt).toLocaleDateString("en-IN", {
                    month: "long",
                    day: "numeric",
                    year: "numeric",
                  })}
                </time>
              </div>
            </div>
          </header>

          {/* Hero Cover Image */}
          <div className="rounded-3xl overflow-hidden border-2 border-zinc-200 shadow-lg bg-zinc-100">
            <img
              src={readingBlog.coverImage}
              alt={readingBlog.title}
              className="w-full max-h-[480px] object-cover"
            />
          </div>

          {/* Optional Video Embed */}
          {readingBlog.videoUrl && (
            <div className="p-4 rounded-2xl bg-zinc-100 border border-zinc-200 space-y-2">
              <div className="flex items-center gap-2 text-xs font-mono font-bold text-black uppercase">
                <svg className="w-4 h-4 text-[#16a34a]" fill="currentColor" viewBox="0 0 24 24">
                  <polygon points="5 3 19 12 5 21 5 3" />
                </svg>
                <span>Featured Video Story</span>
              </div>
              <div className="aspect-video w-full rounded-xl overflow-hidden bg-[#F4F7F9]">
                <iframe
                  src={readingBlog.videoUrl.replace("watch?v=", "embed/")}
                  title={readingBlog.title}
                  className="w-full h-full"
                  allowFullScreen
                />
              </div>
            </div>
          )}

          {/* Formatted SEO Body Content */}
          <div className="space-y-5 font-normal">
            {renderFormattedArticleBlocks(readingBlog.content || readingBlog.excerpt)}
          </div>

          {/* CTA Banner */}
          <div className="p-6 rounded-3xl bg-[#E8F5EE] border border-[#BFE3CE] text-[#0C0C0C] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-lg font-bold text-[#0C0C0C]">Experience QuickPress 24-Hour Laundry</h2>
              <p className="text-xs text-[#333333] mt-1">
                OTP-verified doorstep pickup, separate bag tagging, crisp steam ironing, and live GPS captain tracking.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onOpenModal("booking")}
              className="px-5 py-3 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] text-white font-bold text-xs font-mono uppercase tracking-wider shrink-0 cursor-pointer"
            >
              Schedule Pickup ➔
            </button>
          </div>

          {/* Share Bar */}
          <div className="pt-6 border-t border-zinc-200 flex flex-wrap items-center justify-between gap-4">
            <div className="text-xs font-mono font-bold text-zinc-500">
              Share this article:
            </div>
            <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
              <a
                href={`https://wa.me/?text=${encodeURIComponent(`${readingBlog.title} - Read on QuickPress: ${shareUrl}`)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3.5 py-2 rounded-xl bg-[#F4F7F9] hover:bg-[#05AC5F] hover:text-white transition-all font-bold"
              >
                WhatsApp
              </a>
              <a
                href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(readingBlog.title)}&url=${encodeURIComponent(shareUrl)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3.5 py-2 rounded-xl bg-[#F4F7F9] hover:bg-[#05AC5F] hover:text-white transition-all font-bold"
              >
                X (Twitter)
              </a>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(shareUrl);
                  setCopiedLink(true);
                  setTimeout(() => setCopiedLink(false), 2500);
                }}
                className="px-3.5 py-2 rounded-xl bg-[#22c55e] hover:bg-[#16a34a] text-black font-black cursor-pointer"
              >
                {copiedLink ? "Link Copied ✓" : "Copy Link"}
              </button>
            </div>
          </div>

          {/* Related Stories (Internal Links for Google SEO) */}
          {relatedPosts.length > 0 && (
            <section className="pt-8 border-t border-zinc-200 space-y-5">
              <h2 className="text-xl font-black text-black">More from QuickPress Blog</h2>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                {relatedPosts.map((rel) => (
                  <a
                    key={rel.id}
                    href={`/blog/${rel.slug}`}
                    onClick={(e) => {
                      if (!e.metaKey && !e.ctrlKey) {
                        e.preventDefault();
                        openArticle(rel);
                      }
                    }}
                    className="group rounded-2xl border border-zinc-200 hover:border-black p-4 space-y-2 transition bg-white"
                  >
                    <span className="text-[10px] font-mono font-bold text-[#16a34a] uppercase">
                      {rel.category}
                    </span>
                    <h3 className="text-sm font-black text-black group-hover:text-[#16a34a] line-clamp-2">
                      {rel.title}
                    </h3>
                    <p className="text-xs text-zinc-500 line-clamp-2">{rel.excerpt}</p>
                  </a>
                ))}
              </div>
            </section>
          )}
        </article>
      </div>
    );
  }

  return (
    <div className="pt-20 pb-24 bg-white text-zinc-950 font-sans selection:bg-[#22c55e] selection:text-black overflow-hidden space-y-16">
      {/* ─── Page Title Header ────────────────────────────────────────────── */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 text-center pt-8">
        <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-zinc-100 border border-zinc-200 text-xs font-mono font-bold text-zinc-900 shadow-xs mb-4">
          <span className="w-2 h-2 rounded-full bg-[#22c55e] animate-ping" />
          <span>QUICKPRESS BLOG &amp; STORIES</span>
        </div>
        <h1 className="text-4xl sm:text-6xl font-black text-black tracking-tight">
          Stories, Science &amp; <span className="text-[#16a34a]">The Ground Reality.</span>
        </h1>
        <p className="text-base sm:text-lg text-zinc-600 max-w-2xl mx-auto mt-3 font-medium">
          Insights into India's garment care revolution, engineering hyperlocal dispatch, and fabric restoration science.
        </p>
      </section>

      {/* ─── Hero Slider / Carousel (Zomato-Style Featured Story) ─────────── */}
      {activeSlide && (
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="relative rounded-3xl overflow-hidden border border-[#DDE5ED] hover:border-[#05AC5F] transition-all duration-300 shadow-sm bg-[#F9FAFC] group">
            {/* Background Image with Gradient Overlay */}
            <div className="relative h-[380px] sm:h-[480px] w-full overflow-hidden">
              <img
                src={activeSlide.coverImage}
                alt={activeSlide.title}
                className="w-full h-full object-cover opacity-60 group-hover:scale-105 transition-transform duration-700"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black via-black/60 to-transparent" />

              {/* Slider Controls */}
              <div className="absolute top-6 right-6 flex items-center gap-2 z-20">
                <button
                  type="button"
                  onClick={() => setActiveSliderIndex((prev) => (prev - 1 + sliderBlogs.length) % sliderBlogs.length)}
                  className="w-10 h-10 rounded-full bg-white/20 hover:bg-white text-white hover:text-black backdrop-blur-md flex items-center justify-center transition-all cursor-pointer"
                  aria-label="Previous story"
                >
                  ←
                </button>
                <button
                  type="button"
                  onClick={() => setActiveSliderIndex((prev) => (prev + 1) % sliderBlogs.length)}
                  className="w-10 h-10 rounded-full bg-white/20 hover:bg-white text-white hover:text-black backdrop-blur-md flex items-center justify-center transition-all cursor-pointer"
                  aria-label="Next story"
                >
                  →
                </button>
              </div>

              {/* Slide Content Overlay */}
              <div className="absolute bottom-0 left-0 right-0 p-6 sm:p-12 z-10 space-y-4 max-w-3xl">
                <div className="flex items-center gap-3">
                  <span className="px-3.5 py-1 rounded-full bg-[#22c55e] text-black font-mono font-black text-xs uppercase tracking-wider">
                    {activeSlide.category}
                  </span>
                  {activeSlide.videoUrl && (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/20 text-white backdrop-blur-md text-xs font-mono font-bold">
                      <svg className="w-3.5 h-3.5 fill-current text-[#22c55e]" viewBox="0 0 24 24">
                        <polygon points="5 3 19 12 5 21 5 3" />
                      </svg>
                      <span>Video Story</span>
                    </span>
                  )}
                  <span className="text-xs font-mono text-zinc-300">
                    {activeSlide.readTime}
                  </span>
                </div>

                <h2 className="text-2xl sm:text-4xl md:text-5xl font-black text-white tracking-tight leading-tight">
                  {activeSlide.title}
                </h2>

                <p className="text-xs sm:text-sm text-zinc-300 line-clamp-2 leading-relaxed font-medium">
                  {activeSlide.excerpt}
                </p>

                <div className="pt-2 flex items-center justify-between flex-wrap gap-4">
                  <div className="flex items-center gap-2 text-xs font-mono text-zinc-300">
                    <span className="font-bold text-white">{activeSlide.author}</span>
                    <span>•</span>
                    <span>{activeSlide.authorRole}</span>
                  </div>

                  <a
                    href={`/blog/${activeSlide.slug}`}
                    onClick={(e) => {
                      if (!e.metaKey && !e.ctrlKey) {
                        e.preventDefault();
                        openArticle(activeSlide);
                      }
                    }}
                    className="inline-block px-6 py-3 rounded-xl bg-[#22c55e] hover:bg-[#16a34a] text-black font-black text-xs font-mono uppercase tracking-wider transition-all shadow-lg hover:scale-105 cursor-pointer"
                  >
                    Read Full Story ➔
                  </a>
                </div>
              </div>
            </div>

            {/* Slider Dots */}
            <div className="absolute bottom-3 right-6 flex items-center gap-1.5 z-20">
              {sliderBlogs.map((_, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setActiveSliderIndex(idx)}
                  className={`h-2 rounded-full transition-all cursor-pointer ${
                    activeSliderIndex === idx ? "w-8 bg-[#22c55e]" : "w-2 bg-white/40 hover:bg-white"
                  }`}
                  aria-label={`Go to slide ${idx + 1}`}
                />
              ))}
            </div>
          </div>
        </section>
      )}

      {/* ─── Search & Category Filter Bar ─────────────────────────────────── */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
          {/* Category Pills */}
          <div className="flex flex-wrap items-center gap-2 font-mono text-xs w-full sm:w-auto">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`px-4 py-2 rounded-xl font-bold transition-all border-2 cursor-pointer ${
                  selectedCategory.toLowerCase() === cat.toLowerCase()
                    ? "bg-[#22c55e] text-black border-black shadow-md font-black"
                    : "bg-white text-zinc-700 border-zinc-200 hover:border-black"
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          {/* Search Input */}
          <div className="w-full sm:w-72">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search articles, care tips..."
              className="w-full px-4 py-2.5 rounded-xl border-2 border-zinc-200 text-xs text-black focus:outline-none focus:border-black focus:ring-2 focus:ring-black/10 bg-white font-medium transition-colors"
            />
          </div>
        </div>

        {/* ─── Blog Articles Grid ─────────────────────────────────────────── */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8 pt-4">
          {filteredBlogs.map((blog) => (
            <article
              key={blog.id}
              onClick={() => openArticle(blog)}
              className="group rounded-3xl border-2 border-zinc-200 hover:border-black bg-white overflow-hidden shadow-sm hover:shadow-2xl transition-all duration-300 hover:-translate-y-1.5 cursor-pointer flex flex-col justify-between"
            >
              <div>
                {/* Article Cover Image with Zoom */}
                <div className="relative h-52 w-full overflow-hidden bg-zinc-100">
                  <img
                    src={blog.coverImage}
                    alt={blog.title}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                  />
                  <div className="absolute top-4 left-4 flex items-center gap-2">
                    <span className="px-3 py-1 rounded-full bg-white/90 backdrop-blur-md text-black font-mono font-bold text-[11px] shadow-xs">
                      {blog.category}
                    </span>
                    {blog.videoUrl && (
                      <span className="w-7 h-7 rounded-full bg-black/80 text-white flex items-center justify-center shadow-xs">
                        <svg className="w-3.5 h-3.5 fill-current text-[#22c55e]" viewBox="0 0 24 24">
                          <polygon points="5 3 19 12 5 21 5 3" />
                        </svg>
                      </span>
                    )}
                  </div>
                </div>

                {/* Article Info */}
                <div className="p-6 space-y-3">
                  <div className="flex items-center justify-between text-[11px] font-mono text-zinc-500">
                    <span>{blog.readTime}</span>
                    <span>{new Date(blog.createdAt).toLocaleDateString("en-IN", { month: "short", day: "numeric", year: "numeric" })}</span>
                  </div>

                  <h3 className="text-lg font-black text-black tracking-tight leading-snug group-hover:text-[#16a34a] transition-colors">
                    <a
                      href={`/blog/${blog.slug}`}
                      onClick={(e) => {
                        if (!e.metaKey && !e.ctrlKey) {
                          e.preventDefault();
                          e.stopPropagation();
                          openArticle(blog);
                        }
                      }}
                      className="hover:underline"
                    >
                      {blog.title}
                    </a>
                  </h3>

                  <p className="text-xs text-zinc-600 line-clamp-3 leading-relaxed font-medium">
                    {blog.excerpt}
                  </p>
                </div>
              </div>

              {/* Author Footer */}
              <div className="p-6 pt-0 border-t border-zinc-100 flex items-center justify-between text-xs font-mono">
                <div>
                  <div className="font-bold text-black">{blog.author}</div>
                  <div className="text-[10px] text-zinc-500">{blog.authorRole}</div>
                </div>
                <span className="font-black text-black group-hover:translate-x-1 transition-transform">
                  ➔
                </span>
              </div>
            </article>
          ))}
        </div>

        {isLoadingBlogs && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8 pt-4">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-80 rounded-3xl border border-zinc-200 bg-zinc-100 animate-pulse" />
            ))}
          </div>
        )}

        {!isLoadingBlogs && blogs.length === 0 && (
          <div className="text-center py-20 space-y-3 border-2 border-dashed border-zinc-200 rounded-3xl bg-zinc-50/60">
            <div className="text-4xl">✍️</div>
            <h3 className="text-lg font-black text-black">New QuickPress Stories Coming Soon</h3>
            <p className="text-xs text-zinc-500 max-w-md mx-auto">
              Fresh articles on fabric science, hyperlocal laundry care, and partner stories will appear here as soon as they are published.
            </p>
          </div>
        )}

        {!isLoadingBlogs && blogs.length > 0 && filteredBlogs.length === 0 && (
          <div className="text-center py-16 space-y-3">
            <div className="text-4xl">🔍</div>
            <h3 className="text-lg font-black text-black">No articles match your search</h3>
            <p className="text-xs text-zinc-500">Try searching for different keywords or clear the category filter.</p>
            <button
              type="button"
              onClick={() => {
                setSelectedCategory("All");
                setSearchQuery("");
              }}
              className="px-4 py-2 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] text-white text-xs font-mono font-bold cursor-pointer transition-colors"
            >
              Reset Filters
            </button>
          </div>
        )}
      </section>
    </div>
  );
}


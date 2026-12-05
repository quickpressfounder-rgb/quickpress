export interface HeadSeoConfig {
  title: string;
  description: string;
  canonicalPath: string;
  keywords?: string;
  ogType?: "website" | "article";
  ogImage?: string;
  publishedTime?: string;
  modifiedTime?: string;
  section?: string;
  jsonLd?: Record<string, unknown> | Record<string, unknown>[];
}

const SITE_ORIGIN = "https://withquickpress.com";

function upsertMeta(selector: string, attrKey: "name" | "property", attrValue: string, content: string) {
  let el = document.head.querySelector<HTMLMetaElement>(selector);
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(attrKey, attrValue);
    document.head.appendChild(el);
  }
  el.setAttribute("content", content);
}

function removeMeta(selector: string) {
  document.head.querySelector(selector)?.remove();
}

export function applyHeadSeo(config: HeadSeoConfig) {
  if (typeof document === "undefined") return;

  const cleanPath = config.canonicalPath.startsWith("/")
    ? config.canonicalPath
    : `/${config.canonicalPath}`;
  const canonicalUrl = `${SITE_ORIGIN}${cleanPath === "/" ? "/" : cleanPath}`;
  const image = config.ogImage || `${SITE_ORIGIN}/og-image.jpg`;

  document.title = config.title;
  upsertMeta('meta[name="description"]', "name", "description", config.description);
  if (config.keywords?.trim()) {
    upsertMeta('meta[name="keywords"]', "name", "keywords", config.keywords.trim());
  } else {
    removeMeta('meta[name="keywords"]');
  }

  let canonicalEl = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!canonicalEl) {
    canonicalEl = document.createElement("link");
    canonicalEl.setAttribute("rel", "canonical");
    document.head.appendChild(canonicalEl);
  }
  canonicalEl.setAttribute("href", canonicalUrl);

  upsertMeta('meta[property="og:type"]', "property", "og:type", config.ogType || "website");
  upsertMeta('meta[property="og:title"]', "property", "og:title", config.title);
  upsertMeta('meta[property="og:description"]', "property", "og:description", config.description);
  upsertMeta('meta[property="og:url"]', "property", "og:url", canonicalUrl);
  upsertMeta('meta[property="og:image"]', "property", "og:image", image);
  upsertMeta('meta[name="twitter:card"]', "name", "twitter:card", "summary_large_image");
  upsertMeta('meta[name="twitter:title"]', "name", "twitter:title", config.title);
  upsertMeta('meta[name="twitter:description"]', "name", "twitter:description", config.description);
  upsertMeta('meta[name="twitter:image"]', "name", "twitter:image", image);

  if (config.publishedTime) {
    upsertMeta('meta[property="article:published_time"]', "property", "article:published_time", config.publishedTime);
  } else {
    removeMeta('meta[property="article:published_time"]');
  }
  if (config.modifiedTime) {
    upsertMeta('meta[property="article:modified_time"]', "property", "article:modified_time", config.modifiedTime);
  } else {
    removeMeta('meta[property="article:modified_time"]');
  }
  if (config.section) {
    upsertMeta('meta[property="article:section"]', "property", "article:section", config.section);
  } else {
    removeMeta('meta[property="article:section"]');
  }

  const ldId = "qp-dynamic-seo-jsonld";
  const prev = document.getElementById(ldId);
  if (config.jsonLd) {
    const script = prev || document.createElement("script");
    script.id = ldId;
    script.setAttribute("type", "application/ld+json");
    script.textContent = JSON.stringify(config.jsonLd);
    if (!prev) document.head.appendChild(script);
  } else if (prev) {
    prev.remove();
  }
}


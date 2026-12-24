/**
 * Banner & Revenue Ad Service — GET /api/banners & /api/promotions/banners
 */

import { API_ENDPOINTS } from "../api/config";
import { CACHE_KEYS, readCache, readStaleCache, writeCache } from "../api/cache";
import { apiGet, resolveResource } from "../api/http-client";
import { apiGetJson } from "../../core/transport";
import type { Banner } from "../home-api";

export type { Banner };

export type TrackingAdBanner = {
  id: string;
  title: string;
  subtitle: string;
  sponsorName: string;
  badge: string;
  imageUrl: string;
  ctaText: string;
  ctaLink: string;
  priority: number;
};

function sanitizeEyebrow(raw?: string | null): string {
  const clean = String(raw || "").trim();
  if (!clean || clean.toLowerCase() === "limited period") return "Sponsored";
  return clean;
}

function byPriority(banners: Banner[]): Banner[] {
  return [...banners]
    .map((b) => ({
      ...b,
      eyebrow: sanitizeEyebrow(b.eyebrow),
    }))
    .sort((a, b) => (a.priority ?? 99) - (b.priority ?? 99));
}

export function fetchBanners(
  options: { forceRefresh?: boolean | undefined; signal?: AbortSignal | undefined } = {},
) {
  return resolveResource<Banner[]>({
    forceRefresh: options.forceRefresh,
    request: async () =>
      byPriority(await apiGet<Banner[]>(API_ENDPOINTS.banners, { signal: options.signal })),
    readCache: () => {
      const c = readCache<Banner[]>(CACHE_KEYS.banners);
      return c ? byPriority(c) : null;
    },
    readStaleCache: () => {
      const c = readStaleCache<Banner[]>(CACHE_KEYS.banners);
      return c ? byPriority(c) : null;
    },
    writeCache: (value) => writeCache(CACHE_KEYS.banners, value),
  });
}

/**
 * Fetches revenue ads set in Admin Console -> Promotions -> Offer Banners
 * (audience = "order_tracking" or "customers" / "all").
 */
export async function fetchTrackingAds(): Promise<TrackingAdBanner[]> {
  try {
    const raw = await apiGetJson<any[]>("/api/promotions/banners?audience=order_tracking");
    if (Array.isArray(raw) && raw.length > 0) {
      return raw
        .filter((b) => b && b.isActive !== false && b.title)
        .map((b, idx) => ({
          id: String(b.id || b._id || `ad-${idx}`),
          title: String(b.title || ""),
          subtitle: String(b.subtitle || ""),
          sponsorName: String(b.sponsorName || sanitizeEyebrow(b.badge)),
          badge: sanitizeEyebrow(b.badge),
          imageUrl: String(b.imageUrl || b.image || ""),
          ctaText: String(b.ctaText || "Explore"),
          ctaLink: String(b.ctaLink || "/services"),
          priority: Number(b.priority ?? idx + 1),
        }));
    }
  } catch {
    // Graceful fallback below
  }
  try {
    const homeBanners = await fetchBanners();
    return (homeBanners || []).map((b, idx) => ({
      id: b.id,
      title: b.title,
      subtitle: b.subtitle,
      sponsorName: sanitizeEyebrow(b.eyebrow),
      badge: sanitizeEyebrow(b.eyebrow),
      imageUrl: b.image || "",
      ctaText: b.cta || "Explore",
      ctaLink: b.redirectUrl || "/services",
      priority: Number(b.priority ?? idx + 1),
    }));
  } catch {
    return [];
  }
}

import { apiGetJson } from "../core/transport";

export interface RiderStoryItem {
  id: string;
  title: string;
  tagline: string;
  badge: string;
  badgeBg: string;
  gradient: string;
  icon: string;
  imageUrl?: string;
  points: string[];
  ctaText: string;
  ctaAction: string;
  actionType: "external_link" | "internal_route" | "share" | "google_form";
  audience?: string;
  priority?: number;
  isActive?: boolean;
}

export interface RiderBannerItem {
  id: string;
  title: string;
  subtitle: string;
  badge: string;
  badgeColor: string;
  theme: string;
  rewardAmount: number;
  ctaText: string;
  ctaLink: string;
  actionType: "reward_scratch" | "external_link" | "google_form" | "internal_route";
  audience?: string;
  priority?: number;
  isActive?: boolean;
}

export async function fetchRiderStories(): Promise<RiderStoryItem[]> {
  try {
    const res = await apiGetJson<RiderStoryItem[]>("/api/promotions/stories?audience=riders");
    return Array.isArray(res) ? res.filter((s) => s && s.isActive !== false) : [];
  } catch {
    return [];
  }
}

export async function fetchRiderBanners(): Promise<RiderBannerItem[]> {
  try {
    const res = await apiGetJson<RiderBannerItem[]>("/api/promotions/banners?audience=riders");
    return Array.isArray(res) ? res.filter((b) => b && b.isActive !== false) : [];
  } catch {
    return [];
  }
}

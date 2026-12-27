/**
 * Reviews & 360-Degree Quality Rating API for QuickPress Admin.
 */

import { apiGetJson } from "@/api/core/transport";

export type ReviewsTimeframe =
  | "today"
  | "yesterday"
  | "7d"
  | "30d"
  | "this_month"
  | "all"
  | "custom";

export interface ReviewsFilters {
  timeframe: ReviewsTimeframe;
  dateFrom?: string;
  dateTo?: string;
  role: "all" | "partner" | "rider" | "customer";
  city: string;
  partnerId: string;
  riderId: string;
  ratingFilter: "all" | "5" | "4" | "3_or_less";
  q: string;
}

export const DEFAULT_REVIEWS_FILTERS: ReviewsFilters = {
  timeframe: "all",
  dateFrom: "",
  dateTo: "",
  role: "all",
  city: "all",
  partnerId: "all",
  riderId: "all",
  ratingFilter: "all",
  q: "",
};

export interface ReviewItem {
  id: string;
  orderId: string;
  orderCode?: string;
  sourceRole: "customer" | "partner" | "rider";
  customerName?: string;
  storeName?: string;
  riderName?: string;
  partnerId?: string;
  riderId?: string;
  userId?: string;
  city?: string;
  storeRating?: number | null;
  storeFeedback?: string;
  storeTags?: string[];
  riderRating?: number | null;
  riderFeedback?: string;
  riderTags?: string[];
  customerRating?: number | null;
  customerFeedback?: string;
  customerTags?: string[];
  tipAmount?: number;
  isLowRating?: boolean;
  createdAt: string;
}

export interface PartnerRatingRow {
  partnerId: string;
  name: string;
  city: string;
  avgRating: number;
  rawAverage: number;
  reviewsCount: number;
  fiveStarCount: number;
  lowStarCount: number;
  tier: string;
  badgeTone: string;
  topTags: string[];
  lastReviewedAt: string;
}

export interface RiderRatingRow {
  riderId: string;
  name: string;
  city: string;
  isOwnFleet: boolean;
  avgRating: number;
  rawAverage: number;
  reviewsCount: number;
  fiveStarCount: number;
  lowStarCount: number;
  tier: string;
  perTripBonus: number;
  tipsEarned: number;
  topTags: string[];
  lastReviewedAt: string;
}

export interface ReviewsCommandDataset {
  ok: boolean;
  filtersApplied: ReviewsFilters;
  summary: {
    totalReviews: number;
    partnerRatingsCount: number;
    riderRatingsCount: number;
    customerRatingsCount: number;
    avgStoreRating: number;
    avgRiderRating: number;
    avgCustomerRating: number;
    flaggedLowCount: number;
    tipsTotalAmount: number;
  };
  partnerRatings: PartnerRatingRow[];
  riderRatings: RiderRatingRow[];
  reviews: ReviewItem[];
  facets: {
    cities: string[];
    partners: Array<{ id: string; name: string }>;
    riders: Array<{ id: string; name: string }>;
  };
}

export interface Reviews360Data {
  orderId: string;
  hasCustomerReview: boolean;
  hasPartnerReview: boolean;
  hasRiderReview: boolean;
  customerReview: ReviewItem | null;
  partnerReview: ReviewItem | null;
  riderReview: ReviewItem | null;
  mutualRatings: {
    customerGaveStore: number | null;
    customerGaveRider: number | null;
    partnerGaveRider: number | null;
    partnerGaveCustomer: number | null;
    riderGaveCustomer: number | null;
    riderGaveStore: number | null;
  };
}

export async function fetchReviewsCommand(
  filters: ReviewsFilters
): Promise<ReviewsCommandDataset> {
  const sp = new URLSearchParams();
  if (filters.timeframe) sp.set("timeframe", filters.timeframe);
  if (filters.dateFrom) sp.set("date_from", filters.dateFrom);
  if (filters.dateTo) sp.set("date_to", filters.dateTo);
  if (filters.role && filters.role !== "all") sp.set("role", filters.role);
  if (filters.city && filters.city !== "all") sp.set("city", filters.city);
  if (filters.partnerId && filters.partnerId !== "all") sp.set("partner_id", filters.partnerId);
  if (filters.riderId && filters.riderId !== "all") sp.set("rider_id", filters.riderId);
  if (filters.ratingFilter && filters.ratingFilter !== "all") sp.set("rating_filter", filters.ratingFilter);
  if (filters.q && filters.q.trim()) sp.set("q", filters.q.trim());
  const qs = sp.toString();
  return await apiGetJson<ReviewsCommandDataset>(
    `/api/reviews/admin/command${qs ? `?${qs}` : ""}`
  );
}

export async function fetchAdminReviews(limit: number = 100): Promise<ReviewItem[]> {
  const rows = await apiGetJson<ReviewItem[]>(`/api/reviews/admin?limit=${limit}`);
  return Array.isArray(rows) ? rows : [];
}

export async function fetchOrder360Reviews(orderId: string): Promise<Reviews360Data | null> {
  try {
    return await apiGetJson<Reviews360Data>(
      `/api/orders/${encodeURIComponent(orderId)}/reviews-360`
    );
  } catch {
    return null;
  }
}

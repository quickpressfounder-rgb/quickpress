// Rider dashboard data layer — backed by the shared mock/live backend.
import { apiGetJson, apiPostJson } from "../core/transport";
import type { RiderDashboard, RiderProfile } from "@/shared/types/rider";

type RawDashboard = {
  assigned: number;
  active: number;
  completedToday: number;
  earningsToday: number;
  riderType?: string;
  isOwnFleetStaff?: boolean;
  employerPartnerId?: string;
  employerPartnerName?: string;
  shopCashCollectedToday?: number;
};

export async function fetchRiderDashboard(): Promise<RiderDashboard> {
  const [dashboard, profile] = await Promise.all([
    apiGetJson<RawDashboard>("/api/rider/dashboard"),
    apiGetJson<RiderProfile>("/api/rider/profile"),
  ]);

  const resolvedType = String(
    dashboard.riderType || (profile as any)?.riderType || "quickpress_fleet"
  ).toLowerCase();

  return {
    riderName: profile.fullName,
    isOnline: (profile as RiderProfile & { isOnline?: boolean }).isOnline ?? false,
    todayDeliveries: dashboard.completedToday,
    todayEarnings: dashboard.earningsToday,
    pendingPickups: dashboard.assigned,
    pendingDeliveries: dashboard.active,
    completedDeliveries: dashboard.completedToday,
    rating: profile.rating,
    onlineMinutes: (profile as RiderProfile & { onlineMinutes?: number }).onlineMinutes ?? 0,
    riderType: resolvedType,
    isOwnFleetStaff: Boolean(dashboard.isOwnFleetStaff ?? resolvedType === "partner_own_fleet"),
    employerPartnerId: String(dashboard.employerPartnerId || (profile as any)?.employerPartnerId || ""),
    employerPartnerName: String(dashboard.employerPartnerName || (profile as any)?.employerPartnerName || ""),
    shopCashCollectedToday: Number(dashboard.shopCashCollectedToday || 0),
  };
}

export async function updateRiderStatus(isOnline: boolean) {
  return apiPostJson<{ ok: true; isOnline: boolean }>("/api/rider/online", { isOnline });
}

export async function pushRiderLocation(
  lat: number,
  lng: number,
  extra?: { isMock?: boolean; heading?: number | null; speed?: number | null; accuracy?: number | null }
) {
  return apiPostJson<{ ok: true; lat: number; lng: number }>("/api/rider/location", {
    lat,
    lng,
    ...extra,
  });
}

export interface RiderRateCard {
  ok: boolean;
  city: string;
  currency: string;
  commissionPct: number;
  baseFare: number;
  baseDistanceKm: number;
  perKmRate: number;
  waitingFreeMinutes: number;
  waitingPerMinRate: number;
  maxSurgeMultiplier: number;
  nightBonus: number;
  nightHoursLabel: string;
  reimbursementsNote: string;
}

export interface RiderRatingTierProfile {
  riderId: string;
  rating: number;
  bayesianRating?: number;
  reviewsCount: number;
  isNewRating: boolean;
  badgeTone: string;
  badgeLabel: string;
  ratingTier: string;
  perTripBonus: number;
  dispatchBoost: number;
  holdWave0: boolean;
  topTags: string[];
  perks: string[];
}

export async function fetchRiderRateCard(): Promise<RiderRateCard> {
  return apiGetJson<RiderRateCard>("/api/rider/rate-card");
}

export async function fetchRiderRatingTier(riderId: string): Promise<RiderRatingTierProfile> {
  const raw = await apiGetJson<
    Partial<RiderRatingTierProfile> & {
      displayRating?: number;
      tier?: string;
      perksSummary?: string;
    }
  >(`/api/riders/${encodeURIComponent(riderId)}/rating-tier`);

  const perks = Array.isArray(raw.perks)
    ? raw.perks
    : raw.perksSummary
      ? [raw.perksSummary]
      : [];

  return {
    riderId: raw.riderId || riderId,
    rating: Number(raw.rating ?? raw.displayRating ?? 0),
    ...(raw.bayesianRating !== undefined ? { bayesianRating: raw.bayesianRating } : {}),
    reviewsCount: Number(raw.reviewsCount ?? 0),
    isNewRating: Boolean(raw.isNewRating),
    badgeTone: raw.badgeTone || "new",
    badgeLabel: raw.badgeLabel || "New",
    ratingTier: raw.ratingTier || raw.tier || "New Captain",
    perTripBonus: Number(raw.perTripBonus ?? 0),
    dispatchBoost: Number(raw.dispatchBoost ?? 0),
    holdWave0: Boolean(raw.holdWave0),
    topTags: Array.isArray(raw.topTags) ? raw.topTags : [],
    perks,
  };
}

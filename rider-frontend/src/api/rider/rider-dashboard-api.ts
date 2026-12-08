// Rider dashboard data layer — backed by the shared mock/live backend.
import { apiGetJson, apiPostJson } from "../core/transport";
import type { RiderDashboard, RiderProfile } from "@/shared/types/rider";

type RawDashboard = {
  assigned: number;
  active: number;
  completedToday: number;
  earningsToday: number;
};

export async function fetchRiderDashboard(): Promise<RiderDashboard> {
  const [dashboard, profile] = await Promise.all([
    apiGetJson<RawDashboard>("/api/rider/dashboard"),
    apiGetJson<RiderProfile>("/api/rider/profile"),
  ]);

  return {
    riderName: profile.fullName,
    isOnline: (profile as RiderProfile & { isOnline?: boolean }).isOnline ?? true,
    todayDeliveries: dashboard.completedToday,
    todayEarnings: dashboard.earningsToday,
    pendingPickups: dashboard.assigned,
    pendingDeliveries: dashboard.active,
    completedDeliveries: dashboard.completedToday,
    rating: profile.rating,
    onlineMinutes: (profile as RiderProfile & { onlineMinutes?: number }).onlineMinutes ?? 0,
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
  return apiGetJson<RiderRatingTierProfile>(`/api/riders/${encodeURIComponent(riderId)}/rating-tier`);
}

/**
 * Home Service — orchestrates the Home Screen load.
 *
 * Load order matches the product spec:
 *
 *   Profile → Location → Banners → Categories → Nearby Partners →
 *   Recommended Services → Offers → Notifications Count
 *
 * Profile and location resolve first because nearby partners depend on the
 * resolved location. Everything after that loads in parallel, and each section
 * settles independently so one failing endpoint never blanks the screen.
 */

import { ApiError } from "../api/http-client";
import type {
  Banner,
  Category,
  Offer,
  Partner,
  PopularService,
  Profile,
  RecentOrder,
  Recommendation,
} from "../home-api";
import type { SavedLocation } from "../location";
import { fetchBanners } from "./banner-service";
import { DEFAULT_CATEGORIES, fetchCategories } from "./category-service";
import { fetchLocation } from "./location-service";
import { fetchUnreadNotificationCount } from "./notification-service";
import { fetchOffers } from "./offer-service";
import { fetchNearbyPartners } from "./partner-service";
import { fetchProfile } from "./profile-service";
import {
  fetchPopularServices,
  fetchRecentOrders,
  fetchRecommendations,
} from "./recommendation-service";

export {
  DEFAULT_CATEGORIES,
  fetchBanners,
  fetchCategories,
  fetchLocation,
  fetchNearbyPartners,
  fetchNearbyPartners as fetchPartners,
  fetchOffers,
  fetchPopularServices,
  fetchProfile,
  fetchRecentOrders,
  fetchRecommendations,
  fetchUnreadNotificationCount,
};

export type SectionKey =
  | "profile"
  | "location"
  | "banners"
  | "categories"
  | "partners"
  | "popular"
  | "recommendations"
  | "offers"
  | "recentOrders"
  | "notifications";

export type SectionState<T> = {
  data: T | null;
  loading: boolean;
  error: string | null;
};

export type HomeSections = {
  profile: SectionState<Profile>;
  location: SectionState<SavedLocation>;
  banners: SectionState<Banner[]>;
  categories: SectionState<Category[]>;
  partners: SectionState<Partner[]>;
  popular: SectionState<PopularService[]>;
  recommendations: SectionState<Recommendation[]>;
  offers: SectionState<Offer[]>;
  recentOrders: SectionState<RecentOrder[]>;
  notifications: SectionState<number>;
};

import { CACHE_KEYS, clearCache, readStaleCache } from "../api/cache";
import { readLocation } from "../location";

export const IDLE_SECTION: SectionState<never> = { data: null, loading: true, error: null };

export function emptySections(): HomeSections {
  return {
    profile: { data: null, loading: true, error: null },
    location: { data: readLocation(), loading: false, error: null },
    banners: { data: null, loading: true, error: null },
    categories: { data: [], loading: true, error: null },
    partners: { data: null, loading: true, error: null },
    popular: { data: null, loading: true, error: null },
    recommendations: { data: null, loading: true, error: null },
    offers: { data: null, loading: true, error: null },
    recentOrders: { data: null, loading: true, error: null },
    notifications: { data: 0, loading: false, error: null },
  };
}

export function initialSections(): HomeSections {
  if (typeof window === "undefined") {
    return emptySections();
  }
  const currentLoc = readLocation();
  const cachedProfile = readStaleCache<Profile>(CACHE_KEYS.profile);
  const rawLoc = currentLoc || readStaleCache<SavedLocation>(CACHE_KEYS.location);
  const cachedLocation = (rawLoc && rawLoc.city && rawLoc.area !== "Current Location") ? rawLoc : null;
  const cachedBanners = readStaleCache<Banner[]>(CACHE_KEYS.banners);
  const cachedCategories = readStaleCache<Category[]>(CACHE_KEYS.categories) || [];

  // City-scoped cache keys for partners and popular services (never leak another city's stale partners)
  const cityKey = cachedLocation?.city ? cachedLocation.city.trim().toLowerCase() : "none";
  const areaKey = cachedLocation?.area ? cachedLocation.area.trim().toLowerCase() : "none";
  const partnerCacheKey = `${CACHE_KEYS.partners}:${cityKey}:${areaKey}`;
  const cachedPartners = cachedLocation?.city
    ? readStaleCache<Partner[]>(partnerCacheKey as any)
    : readStaleCache<Partner[]>(CACHE_KEYS.partners);

  const popParams = new URLSearchParams();
  if (cachedLocation?.city) popParams.set("city", cachedLocation.city);
  if (cachedLocation?.area) popParams.set("area", cachedLocation.area);
  const popQuery = popParams.toString();
  const popCacheKey = popQuery ? `${CACHE_KEYS.popular}:${popQuery}` : CACHE_KEYS.popular;
  const cachedPopular = cachedLocation?.city
    ? readStaleCache<PopularService[]>(popCacheKey as any)
    : readStaleCache<PopularService[]>(CACHE_KEYS.popular);

  const cachedRecommendations = readStaleCache<Recommendation[]>(CACHE_KEYS.recommendations);
  const cachedOffers = readStaleCache<Offer[]>(CACHE_KEYS.offers);
  const cachedRecentOrders = readStaleCache<RecentOrder[]>(CACHE_KEYS.recentOrders);
  const cachedNotifications = readStaleCache<number>(CACHE_KEYS.unreadNotifications);

  return {
    profile: { data: cachedProfile, loading: !cachedProfile, error: null },
    location: { data: cachedLocation, loading: !cachedLocation, error: null },
    banners: { data: cachedBanners, loading: !cachedBanners, error: null },
    categories: { data: cachedCategories, loading: false, error: null },
    partners: { data: cachedPartners, loading: !cachedPartners, error: null },
    popular: { data: cachedPopular, loading: !cachedPopular, error: null },
    recommendations: { data: cachedRecommendations, loading: !cachedRecommendations, error: null },
    offers: { data: cachedOffers, loading: !cachedOffers, error: null },
    recentOrders: { data: cachedRecentOrders, loading: !cachedRecentOrders, error: null },
    notifications: { data: cachedNotifications, loading: false, error: null },
  };
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.userMessage;
  return "Something went wrong. Please try again.";
}

export type LoadHomeOptions = {
  forceRefresh?: boolean | undefined;
  signal?: AbortSignal | undefined;
  /** Called as each section settles so the UI can render progressively. */
  onSection: <K extends SectionKey>(key: K, state: HomeSections[K]) => void;
};

function settle<T>(
  key: SectionKey,
  promise: Promise<T>,
  onSection: LoadHomeOptions["onSection"],
): Promise<void> {
  return promise.then(
    (data) => {
      onSection(key as never, { data, loading: false, error: null } as never);
    },
    (error: unknown) => {
      onSection(key as never, { data: null, loading: false, error: errorMessage(error) } as never);
    },
  );
}

/** Load every Home Screen section. Resolves once all sections have settled. */
export async function loadHome(options: LoadHomeOptions): Promise<void> {
  const { forceRefresh, signal, onSection } = options;
  const shared = { forceRefresh, signal } as const;

  const currentLoc = readLocation();

  // All 10 sections fire IN PARALLEL at millisecond zero without waterfalls
  const profilePromise = settle("profile", fetchProfile(shared), onSection);

  const locationPromise = fetchLocation(shared).then(
    (location) => {
      onSection("location", { data: location, loading: false, error: null });
      // If live location resolved differently from currentLoc, re-fetch partners & popular in background
      if (
        location &&
        currentLoc &&
        (location.city !== currentLoc.city || location.area !== currentLoc.area)
      ) {
        void settle("partners", fetchNearbyPartners({ ...shared, location }), onSection);
        void settle("popular", fetchPopularServices({ ...shared, location }), onSection);
      }
      return location;
    },
    () => {
      onSection("location", { data: null, loading: false, error: null });
      return null as SavedLocation | null;
    },
  );

  // Directly start partners, popular and recentOrders using current location at millisecond zero!
  const partnersPromise = settle(
    "partners",
    fetchNearbyPartners({ ...shared, location: currentLoc }),
    onSection,
  );

  const popularPromise = settle(
    "popular",
    fetchPopularServices({ ...shared, forceRefresh: true, location: currentLoc }),
    onSection,
  );

  const recentOrdersPromise = settle("recentOrders", fetchRecentOrders(shared), onSection);
  const bannersPromise = settle("banners", fetchBanners(shared), onSection);
  const categoriesPromise = settle("categories", fetchCategories({ ...shared, forceRefresh: true }), onSection);
  const recommendationsPromise = settle("recommendations", fetchRecommendations({ ...shared, forceRefresh: true }), onSection);
  const offersPromise = settle("offers", fetchOffers(shared), onSection);
  const notificationsPromise = settle("notifications", fetchUnreadNotificationCount(shared), onSection);

  await Promise.all([
    profilePromise,
    locationPromise,
    partnersPromise,
    popularPromise,
    recentOrdersPromise,
    bannersPromise,
    categoriesPromise,
    recommendationsPromise,
    offersPromise,
    notificationsPromise,
  ]);
}

/** Pull-to-refresh: drop cached Home data so every endpoint is re-read. */
export function invalidateHomeCache() {
  clearCache();
}

export const fetchHomeSections = loadHome;
export const refreshHomeSections = loadHome;

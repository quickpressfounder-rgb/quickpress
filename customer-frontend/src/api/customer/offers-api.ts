/**
 * Offers data layer — every function is one backend endpoint:
 *
 *   GET  /api/offers/page      -> banners, special offers, scratch cards, points
 *   GET  /api/offers           -> offers + coupons catalogue
 *   POST /api/offers/{code}/apply
 */

import { apiGetJson, apiPostJson } from "../core/transport";
import {
  redeemLoyaltyPoints,
  scratchLoyaltyCard,
  type LoyaltyScratchCard,
  type RedeemPointsResult,
  type ScratchRevealResult,
} from "./loyalty-api";

export const OFFERS_API_ENDPOINTS = {
  page: "/api/offers/page",
  offers: "/api/offers",
  apply: "/api/offers/{code}/apply",
} as const;

export type OfferBanner = {
  id: string;
  eyebrow: string;
  title: string;
  subtitle: string;
  tone: "festival" | "discount" | "cashback";
};

export type Coupon = {
  id: string;
  code: string;
  discount: string;
  description: string;
  expiry: string;
  minOrder: number;
};

export type SpecialOffer = {
  id: string;
  kind: "first-order" | "referral" | "membership" | "festival";
  title: string;
  description: string;
  highlight: string;
};

export type ScratchCard = LoyaltyScratchCard;
export type ScratchResult = ScratchRevealResult;
export type RedeemResult = RedeemPointsResult;

export type OffersPage = {
  banners: OfferBanner[];
  specialOffers: SpecialOffer[];
  scratchCards: ScratchCard[];
  rewardPoints: number;
};

/** GET /api/offers/page */
export async function fetchOffers(): Promise<OffersPage> {
  return apiGetJson<OffersPage>(OFFERS_API_ENDPOINTS.page);
}

/** GET /api/offers — coupons the customer can apply. */
export async function fetchCoupons(): Promise<Coupon[]> {
  const payload = await apiGetJson<any>(OFFERS_API_ENDPOINTS.offers);
  const list = Array.isArray(payload) ? payload : (payload?.coupons ?? payload?.offers ?? []);
  return list.map((coupon: any) => ({
    id: String(coupon.id || coupon._id || coupon.code),
    code: String(coupon.code || ""),
    discount: String(coupon.discount || coupon.discountLabel || "Special discount"),
    description: String(coupon.description || `Min order ₹${coupon.minOrder || 99}`),
    expiry: String(coupon.expiry || coupon.expiresAt || ""),
    minOrder: Number(coupon.minOrder || 0),
  }));
}

/** POST /api/offers/{code}/apply */
export async function applyCoupon(
  code: string,
  context?: { cartTotal?: number; city?: string; pincode?: string; userId?: string },
): Promise<{
  ok: boolean;
  code: string;
  discount: number;
  savedForCheckout?: boolean;
  minOrder?: number;
  message?: string;
}> {
  const clean = code.trim().toUpperCase();
  const result = await apiPostJson<{
    ok?: boolean;
    code?: string;
    discount?: number;
    savedForCheckout?: boolean;
    minOrder?: number;
    message?: string;
  }>(`/api/offers/${encodeURIComponent(clean)}/apply`, context ?? {});
  return {
    ok: result?.ok === true,
    code: String(result?.code || clean),
    discount: Number(result?.discount ?? 0),
    ...(result?.savedForCheckout ? { savedForCheckout: true } : {}),
    ...(result?.minOrder != null ? { minOrder: Number(result.minOrder) } : {}),
    ...(result?.message ? { message: String(result.message) } : {}),
  };
}

export { scratchLoyaltyCard, redeemLoyaltyPoints };

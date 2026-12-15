/**
 * Customer Loyalty & Scratch Card API client (Admin-Controlled Rules Engine).
 *
 *   GET  /api/loyalty/dashboard             -> points balance, pending, ₹ worth, rate, cards
 *   GET  /api/loyalty/order-card/{orderId}  -> scratch card for a placed order
 *   POST /api/loyalty/scratch/{cardId}      -> atomic card reveal & point credit
 *   POST /api/loyalty/redeem                -> convert points to real wallet cash (default 10 pts = ₹1)
 */

import { apiGetJson, apiPostJson } from "../core/transport";

export type LoyaltyScratchCard = {
  id: string;
  orderId: string;
  orderCode: string;
  points: number | null;
  worthRupees: number | null;
  reward: string;
  caption: string;
  status: "unscratched" | "scratched" | "voided" | string;
  scratched: boolean;
  unlockedForRedemption: boolean;
  createdAt: string;
  scratchedAt?: string | null;
};

export type LoyaltyDashboard = {
  pointsBalance: number;
  pendingPoints: number;
  worthRupees: number;
  pendingWorthRupees: number;
  conversionRateLabel: string;
  pointsPerRupee: number;
  minRedeemPoints: number;
  scratchCards: LoyaltyScratchCard[];
  unscratchedCount: number;
  campaignActive: boolean;
};

export type ScratchRevealResult = {
  ok: boolean;
  alreadyScratched: boolean;
  cardId: string;
  card: LoyaltyScratchCard;
  points: number;
  pointsAwarded: number;
  worthRupees: number;
  rupeeValue: number;
  unlockedForRedemption: boolean;
  totalPointsBalance: number;
  newTotalPoints: number;
  pendingPoints: number;
  totalWorthRupees: number;
};

export type RedeemPointsResult = {
  ok: boolean;
  redeemedPoints: number;
  creditedRupees: number;
  remainingPoints: number;
  pendingPoints: number;
  walletBalance: number;
  newWorthRupees: number;
  pointsPerRupee: number;
  message?: string;
};

export async function fetchLoyaltyDashboard(): Promise<LoyaltyDashboard> {
  return apiGetJson<LoyaltyDashboard>("/api/loyalty/dashboard");
}

export async function fetchOrderScratchCard(orderId: string): Promise<{
  ok: boolean;
  eligible?: boolean;
  card: LoyaltyScratchCard | null;
  deliverySavings?: number;
  isFreeDelivery?: boolean;
  plusSavingsBanner?: string | null;
  pointsPerRupee: number;
  conversionRateLabel: string;
  campaignActive: boolean;
}> {
  return apiGetJson(`/api/loyalty/order-card/${encodeURIComponent(orderId)}`);
}

export async function scratchLoyaltyCard(cardId: string): Promise<ScratchRevealResult> {
  const res = await apiPostJson<any>(`/api/loyalty/scratch/${encodeURIComponent(cardId)}`, {});
  const pts = Number(res.pointsAwarded ?? res.points ?? 0);
  const worth = Number(res.worthRupees ?? res.rupeeValue ?? 0);
  const avail = Number(res.totalPointsBalance ?? res.newTotalPoints ?? 0);
  return {
    ...res,
    ok: Boolean(res.ok),
    points: pts,
    pointsAwarded: pts,
    worthRupees: worth,
    rupeeValue: worth,
    totalPointsBalance: avail,
    newTotalPoints: avail,
    pendingPoints: Number(res.pendingPoints ?? 0),
    unlockedForRedemption: res.unlockedForRedemption !== false,
  };
}

export async function redeemLoyaltyPoints(points: number): Promise<RedeemPointsResult> {
  const res = await apiPostJson<any>("/api/loyalty/redeem", { points });
  const credited = Number(res.creditedRupees ?? res.rupeesCredited ?? 0);
  const remaining = Number(res.remainingPoints ?? res.newPointsBalance ?? 0);
  const walletBal = Number(res.walletBalance ?? res.newWalletBalance ?? 0);
  return {
    ...res,
    ok: Boolean(res.ok),
    redeemedPoints: Number(res.redeemedPoints ?? res.pointsRedeemed ?? points),
    creditedRupees: credited,
    remainingPoints: remaining,
    pendingPoints: Number(res.pendingPoints ?? 0),
    walletBalance: walletBal,
    newWorthRupees: Number(res.newWorthRupees ?? res.newPointsWorth ?? 0),
    pointsPerRupee: Number(res.pointsPerRupee ?? 10),
  };
}


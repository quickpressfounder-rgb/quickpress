import { apiGetJson } from "../core/transport";

export type LeaderboardPeriod = "today" | "weekly" | "all_time";

export type LeaderboardCaptain = {
  id: string;
  name: string;
  riderId: string;
  avatar: string;
  rank?: number;
  trips: number;
  earnings: number;
  rating: number;
  isMe: boolean;
  city: string;
  badge?: string;
  reward?: string;
};

export type MyRankInfo = {
  rank: number;
  trips: number;
  earnings: number;
  rating: number;
  gapToNextRank: number;
  bonusStatus: string;
  nextPrize: string;
};

export type PrizePoolItem = {
  place: string;
  reward: string;
  icon: string;
  color: "amber" | "slate" | "emerald";
};

export type LeaderboardResponse = {
  city: string;
  period: LeaderboardPeriod;
  totalCaptains: number;
  myRank: MyRankInfo;
  topThree: LeaderboardCaptain[];
  leaderboard: LeaderboardCaptain[];
  prizes: PrizePoolItem[];
};

export async function fetchCityLeaderboard(
  period: LeaderboardPeriod = "today",
  city?: string
): Promise<LeaderboardResponse> {
  const params: Record<string, string> = { period };
  if (city) params["city"] = city;
  return apiGetJson<LeaderboardResponse>("/api/rider/leaderboard", {
    params,
  });
}

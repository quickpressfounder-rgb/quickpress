import {
  Building2,
  Compass,
  IndianRupee,
  MapPin,
  Store,
  TrendingUp,
  Truck,
} from "lucide-react";

export type CitiesKpiKey =
  | "operating_states_cities"
  | "serviceable_pincodes"
  | "city_gmv"
  | "city_margin"
  | "city_partners"
  | "city_fleet";

export interface CitiesKpiMeta {
  key: CitiesKpiKey;
  label: string;
  shortLabel: string;
  description: string;
  icon: typeof Building2;
  isCount?: boolean;
}

export const CITIES_KPI_LIST: CitiesKpiMeta[] = [
  {
    key: "operating_states_cities",
    label: "Operating States & City Hubs",
    shortLabel: "States & Cities",
    description: "Registered Indian states and city hubs in the QuickPress territory network",
    icon: Building2,
    isCount: true,
  },
  {
    key: "serviceable_pincodes",
    label: "Serviceable Pincodes & Sectors",
    shortLabel: "Pincodes & Sectors",
    description: "Verified 6-digit postal zones mapped to active cities and local sectors",
    icon: MapPin,
    isCount: true,
  },
  {
    key: "city_gmv",
    label: "Reconciled City Territory GMV",
    shortLabel: "Territory GMV",
    description: "Paid and COD-realized non-cancelled, non-refunded order value across cities",
    icon: IndianRupee,
    isCount: false,
  },
  {
    key: "city_margin",
    label: "Territory Platform Commission",
    shortLabel: "Net Commission",
    description: "Realized platform commission and service fees earned across operating cities",
    icon: TrendingUp,
    isCount: false,
  },
  {
    key: "city_partners",
    label: "Partner Laundromat Hubs",
    shortLabel: "Partner Stores",
    description: "Verified laundromat stores across Independent, Chain & Franchise Collab tracks",
    icon: Store,
    isCount: true,
  },
  {
    key: "city_fleet",
    label: "Stationed Delivery Fleet",
    shortLabel: "Captains & Fleet",
    description: "Delivery Captains assigned to serviceable pincodes and city zones",
    icon: Truck,
    isCount: true,
  },
];

export const VALID_CITIES_KPI_KEYS = new Set<string>(CITIES_KPI_LIST.map((k) => k.key));

export const INDIAN_STATES_PRESETS: Array<{ state: string; code: string; region: string; capital: string }> = [
  { state: "Uttar Pradesh", code: "UP", region: "North", capital: "Lucknow" },
  { state: "Delhi", code: "DL", region: "North", capital: "New Delhi" },
  { state: "Haryana", code: "HR", region: "North", capital: "Chandigarh" },
  { state: "Rajasthan", code: "RJ", region: "North", capital: "Jaipur" },
  { state: "Maharashtra", code: "MH", region: "West", capital: "Mumbai" },
  { state: "Karnataka", code: "KA", region: "South", capital: "Bengaluru" },
  { state: "Gujarat", code: "GJ", region: "West", capital: "Gandhinagar" },
  { state: "Madhya Pradesh", code: "MP", region: "Central", capital: "Bhopal" },
  { state: "Punjab", code: "PB", region: "North", capital: "Chandigarh" },
  { state: "Uttarakhand", code: "UK", region: "North", capital: "Dehradun" },
  { state: "Bihar", code: "BR", region: "East", capital: "Patna" },
  { state: "West Bengal", code: "WB", region: "East", capital: "Kolkata" },
  { state: "Telangana", code: "TS", region: "South", capital: "Hyderabad" },
  { state: "Tamil Nadu", code: "TN", region: "South", capital: "Chennai" },
  { state: "Kerala", code: "KL", region: "South", capital: "Thiruvananthapuram" },
];

export function formatInr(v: number): string {
  const num = Number(v || 0);
  const abs = Math.abs(num);
  return `${num < 0 ? "-" : ""}₹${abs.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

export function formatTrackLabel(track?: string, usesOwnRiders?: boolean): string {
  if (usesOwnRiders) return "Own Fleet";
  const t = String(track || "").toLowerCase();
  if (t === "franchise_collab") return "Collab Store";
  if (t === "regional_chain") return "Regional Chain";
  return "Independent";
}

export { Compass };


/**
 * Master City, State, Sector & Zone Delivery Engine API Client
 *
 * GET /api/admin/cities/intelligence       -> Complete cities & zones with live tracking metrics
 * GET /api/admin/cities/stats              -> Top geo KPI metrics
 * GET /api/admin/cities/{id}/360           -> Full 360 city & zone profile
 * PATCH /api/admin/cities/{id}/radius      -> Update delivery radius & delivery fees
 * POST /api/admin/cities/{id}/zones        -> Add operational sector / zone
 * PUT /api/admin/cities/{id}/zones/{zoneId}-> Update sector / zone geofence
 * DELETE /api/admin/cities/{id}/zones/{zoneId} -> Remove zone
 * POST /api/admin/partners/{id}/assign-zone-> Map partner store to sector/zone
 * POST /api/admin/riders/{id}/assign-pincodes -> Map rider to operating pincodes / territory
 * POST/PUT/DELETE /api/admin/cities        -> City lifecycle management
 */
import { apiGetJson, apiPostJson, apiPutJson, apiPatchJson, apiDeleteJson } from "@/api/core/transport";

export type CityZone = {
  zoneId: string;
  id?: string;
  name: string;
  sector: string;
  radiusKm: number;
  lat: number;
  lng: number;
  pincodes: string[];
  status: "Operational" | "High Demand Surge" | "Paused" | string;
  baseFee: number;
  surgeMultiplier?: number;
};

export type CityFinancials = {
  grossRevenue: number;
  platformCommission: number;
  partnerEarnings: number;
  riderEarnings: number;
  totalOrders: number;
  deliveredOrders: number;
  liveOrders: number;
  cancelledOrders: number;
  aov: number;
};

export type CityPartner = {
  id: string;
  name: string;
  storeName?: string;
  address: string;
  phone: string;
  state?: string;
  city?: string;
  sector?: string;
  zoneId?: string;
  area?: string;
  pincode?: string;
  servicePincodes?: string[];
  latitude?: number;
  longitude?: number;
  serviceRadiusKm?: number;
  rating: number;
  status: string;
  enabled?: boolean;
};

export type CityCaptain = {
  id?: string;
  riderId: string;
  name: string;
  phone: string;
  vehicle: string;
  plate: string;
  state?: string;
  city?: string;
  sector?: string;
  zoneId?: string;
  pincode?: string;
  pincodes?: string[];
  operatingPincodes?: string[];
  rating: number;
  liveState: "Online" | "On delivery" | "Offline" | string;
  trips: number;
  earnings: number;
};

export type CityCustomer = {
  id: string;
  name: string;
  phone: string;
  city: string;
};

export type CityIntelligence = {
  _id: string;
  id: string;
  city: string;
  name: string;
  state: string;
  country: string;
  tier: string;
  status: "Live" | "Pilot" | "Paused" | "Coming Soon";
  deliveryRadiusKm: number;
  pickupRadius: string;
  baseDeliveryFee: number;
  perKmFee: number;
  freeDeliveryAbove: number;
  minOrderValue: number;
  surgeMultiplier: number;
  center: { lat: number; lng: number };
  pincodes: string[];
  zones: CityZone[];
  totalZones: number;
  financials: CityFinancials;
  totalCustomers: number;
  totalPartners: number;
  activePartners: number;
  totalRiders: number;
  onlineRiders: number;
  partnerList: CityPartner[];
  riderList: CityCaptain[];
  customerList: CityCustomer[];
  recentOrders: Array<{
    id: string;
    code: string;
    customer: string;
    partner: string;
    rider: string;
    amount: number;
    status: string;
    placedAt: string;
  }>;
};

export type CityStats = {
  totalCities: number;
  totalZones: number;
  totalGeoRevenue: number;
  totalCityCustomers: number;
  totalPartnerHubs: number;
  totalActiveCaptains: number;
  avgDeliveryRadius: number;
};

export type AdminCity = CityIntelligence;

export type AdminState = {
  state: string;
  citiesCount: number;
  liveCities: number;
  partners: number;
  riders: number;
  customers: number;
  orders: number;
  sales: number;
};

export type AdminArea = {
  id: string;
  area: string;
  city: string;
  cityId?: string;
  state?: string;
  pincode: string;
  zone: string;
  status: "Live" | "Paused";
};

export type DeliveryZone = {
  id: string;
  zone: string;
  city: string;
  areas: number;
  slots: string;
  radius: string;
};

/** GET /api/admin/cities/intelligence */
export async function fetchCitiesIntelligence(): Promise<CityIntelligence[]> {
  try {
    const rows = await apiGetJson<CityIntelligence[]>("/api/admin/cities/intelligence");
    return Array.isArray(rows) ? rows : [];
  } catch (err) {
    console.error("fetchCitiesIntelligence error:", err);
    return [];
  }
}

/** GET /api/admin/cities/stats */
export async function fetchCityStats(): Promise<CityStats> {
  return await apiGetJson<CityStats>("/api/admin/cities/stats");
}

/** GET /api/admin/cities/{id}/360 */
export async function fetchCity360(id: string): Promise<CityIntelligence> {
  return await apiGetJson<CityIntelligence>(`/api/admin/cities/${encodeURIComponent(id)}/360`);
}

/** PATCH /api/admin/cities/{id}/radius */
export async function updateCityRadius(
  id: string,
  payload: {
    deliveryRadiusKm?: number;
    baseDeliveryFee?: number;
    perKmFee?: number;
    freeDeliveryAbove?: number;
    minOrderValue?: number;
    surgeMultiplier?: number;
    status?: string;
  },
) {
  return await apiPatchJson<CityIntelligence>(`/api/admin/cities/${encodeURIComponent(id)}/radius`, payload);
}

/** POST /api/admin/cities/{id}/zones */
export async function addCityZone(
  id: string,
  payload: {
    name: string;
    sector: string;
    radiusKm: number;
    lat?: number;
    lng?: number;
    pincodes?: string[];
    baseFee?: number;
    status?: string;
  },
) {
  return await apiPostJson<CityIntelligence>(`/api/admin/cities/${encodeURIComponent(id)}/zones`, payload);
}

/** PUT /api/admin/cities/{id}/zones/{zoneId} */
export async function updateCityZone(
  cityId: string,
  zoneId: string,
  payload: Partial<CityZone>,
) {
  return await apiPutJson<CityIntelligence>(`/api/admin/cities/${encodeURIComponent(cityId)}/zones/${encodeURIComponent(zoneId)}`, payload);
}

/** DELETE /api/admin/cities/{id}/zones/{zoneId} */
export async function deleteCityZone(cityId: string, zoneId: string) {
  return await apiDeleteJson<CityIntelligence>(`/api/admin/cities/${encodeURIComponent(cityId)}/zones/${encodeURIComponent(zoneId)}`);
}

/** POST /api/admin/partners/{id}/assign-zone */
export async function assignPartnerTerritory(
  partnerId: string,
  payload: {
    state?: string;
    city?: string;
    sector?: string;
    zoneId?: string;
    latitude?: number;
    longitude?: number;
    serviceRadiusKm?: number;
  },
) {
  return await apiPostJson<any>(`/api/admin/partners/${encodeURIComponent(partnerId)}/assign-zone`, payload);
}

/** POST /api/admin/riders/{id}/assign-pincodes */
export async function assignRiderTerritory(
  riderId: string,
  payload: {
    state?: string;
    city?: string;
    sector?: string;
    zoneId?: string;
    pincode?: string;
    primaryPincode?: string;
    pincodes?: string[];
    operatingPincodes?: string[];
  },
) {
  const operatingPincodes =
    payload.operatingPincodes ??
    payload.pincodes ??
    (payload.pincode ? [payload.pincode] : []);
  const primaryPincode = payload.pincode ?? payload.primaryPincode ?? operatingPincodes[0];
  return await apiPostJson<any>(
    `/api/admin/riders/${encodeURIComponent(riderId)}/assign-pincodes`,
    {
      operatingPincodes,
      pincodes: operatingPincodes,
      ...(primaryPincode ? { pincode: primaryPincode, primaryPincode } : {}),
      ...(payload.city ? { city: payload.city } : {}),
      ...(payload.state ? { state: payload.state } : {}),
    },
  );
}

export async function fetchCities(): Promise<CityIntelligence[]> {
  return await fetchCitiesIntelligence();
}

export async function fetchStates(): Promise<AdminState[]> {
  try {
    return await apiGetJson<AdminState[]>("/api/admin/states");
  } catch {
    return [];
  }
}

export async function saveState(payload: {
  state: string;
  code?: string;
  region?: string;
  capital?: string;
  tier?: string;
  status?: string;
  initialCity?: string;
}) {
  return await apiPostJson<AdminState & { id?: string; code?: string; region?: string; capital?: string; status?: string; pincodesCount?: number }>("/api/admin/states", payload);
}

export async function deleteState(stateId: string) {
  return await apiDeleteJson<{ deleted: boolean; stateId: string }>(`/api/admin/states/${encodeURIComponent(stateId)}`);
}

export async function fetchAreas(cityId?: string): Promise<AdminArea[]> {
  try {
    const q = cityId ? `?cityId=${cityId}` : "";
    const rows = await apiGetJson<any[]>(`/api/admin/areas${q}`);
    return (rows || []).map((r) => ({
      id: r._id || r.id,
      area: r.area,
      city: r.city,
      cityId: r.cityId,
      state: r.state || "Uttar Pradesh",
      pincode: r.pincode || "—",
      zone: r.zone || "Zone 1",
      status: r.status || "Live",
    }));
  } catch {
    return [];
  }
}

export async function toggleCityStatus(cityId: string, status: "Live" | "Pilot" | "Paused" | "Coming Soon") {
  return await apiPatchJson<CityIntelligence>(`/api/admin/cities/${encodeURIComponent(cityId)}/status`, { status });
}

export async function saveCity(payload: {
  city: string;
  name?: string;
  state: string;
  district?: string;
  country?: string;
  pickupRadius?: string;
  deliveryRadiusKm?: number;
  baseDeliveryFee?: number;
  perKmFee?: number;
  freeDeliveryAbove?: number;
  minOrderValue?: number;
  surgeMultiplier?: number;
  pincodes?: string[];
  tier?: string;
  status?: string;
}) {
  return await apiPostJson<CityIntelligence>("/api/admin/cities", {
    city: payload.city,
    name: payload.name || payload.city,
    state: payload.state || "Uttar Pradesh",
    ...(payload.district ? { district: payload.district } : {}),
    country: payload.country || "India",
    deliveryRadiusKm: payload.deliveryRadiusKm ?? 15.0,
    baseDeliveryFee: payload.baseDeliveryFee ?? 20.0,
    ...(payload.perKmFee !== undefined ? { perKmFee: payload.perKmFee } : {}),
    ...(payload.freeDeliveryAbove !== undefined ? { freeDeliveryAbove: payload.freeDeliveryAbove } : {}),
    ...(payload.minOrderValue !== undefined ? { minOrderValue: payload.minOrderValue } : {}),
    surgeMultiplier: payload.surgeMultiplier ?? 1.0,
    pincodes: payload.pincodes || [],
    tier: payload.tier || "Tier-2",
    status: payload.status || "Live",
  });
}

export async function updateCity(
  cityId: string,
  payload: {
    city?: string;
    name?: string;
    state?: string;
    district?: string;
    tier?: string;
    status?: string;
    deliveryRadiusKm?: number;
    baseDeliveryFee?: number;
    perKmFee?: number;
    freeDeliveryAbove?: number;
    minOrderValue?: number;
    surgeMultiplier?: number;
  },
) {
  return await apiPutJson<CityIntelligence>(`/api/admin/cities/${encodeURIComponent(cityId)}`, payload);
}

export async function deleteCity(cityId: string) {
  return await apiDeleteJson<{ deleted: boolean; cityId: string }>(`/api/admin/cities/${encodeURIComponent(cityId)}`);
}

export async function saveArea(payload: { area: string; city: string; state: string; pincode: string; zone: string }) {
  return await apiPostJson<AdminArea>("/api/admin/areas", payload);
}

export async function deleteArea(areaId: string) {
  return await apiDeleteJson<{ ok: boolean }>(`/api/admin/areas/${encodeURIComponent(areaId)}`);
}

export async function fetchZones(): Promise<DeliveryZone[]> {
  const cities = await fetchCitiesIntelligence();
  return cities.map((c) => ({
    id: `zone-${c.id}`,
    zone: `${c.city} Express Zone`,
    city: c.city,
    areas: c.totalZones || 4,
    slots: "8 AM – 12 PM, 12 PM – 4 PM, 4 PM – 8 PM",
    radius: `${c.deliveryRadiusKm} km`,
  }));
}

export type PincodePartner = {
  id: string;
  name: string;
  storeName?: string;
  address: string;
  phone: string;
  rating: number;
  status: string;
  city?: string;
  state?: string;
  pincode?: string;
  servicePincodes?: string[];
  enabled?: boolean;
};

export type PincodeCaptain = {
  id?: string;
  riderId: string;
  name: string;
  phone: string;
  vehicle: string;
  plate: string;
  rating: number;
  liveState: string;
  city?: string;
  pincode?: string;
  pincodes?: string[];
  trips: number;
  earnings: number;
};

export type PincodeDetail = {
  pincode: string;
  areaName: string;
  city: string;
  state: string;
  status: "Active" | "Paused" | string;
  baseFee: number;
  surgeMultiplier: number;
  totalOrders: number;
  deliveredOrders: number;
  grossRevenue: number;
  platformCommission: number;
  partnerEarnings: number;
  riderEarnings: number;
  aov: number;
  partnersCount: number;
  partners: PincodePartner[];
  topPartner: PincodePartner | null;
  ridersCount: number;
  onlineRidersCount: number;
  riders: PincodeCaptain[];
  topRider: PincodeCaptain | null;
  customersCount: number;
  recentOrders: Array<{
    id: string;
    code: string;
    customer: string;
    partner: string;
    rider: string;
    amount: number;
    status: string;
    placedAt: string;
  }>;
};

export type CityPincodesIntelligence = {
  cityId: string;
  city: string;
  name: string;
  state: string;
  tier: string;
  status: string;
  totalPincodes: number;
  activePincodes: number;
  totalGMV: number;
  totalOrders: number;
  pincodes: PincodeDetail[];
};

export async function fetchCityPincodesIntelligence(cityId: string): Promise<CityPincodesIntelligence> {
  return await apiGetJson<CityPincodesIntelligence>(`/api/admin/cities/${encodeURIComponent(cityId)}/pincodes-intelligence`);
}

export async function addCityPincode(
  cityId: string,
  payload: {
    pincode: string;
    areaName?: string;
    district?: string;
    baseFee?: number;
    surgeMultiplier?: number;
    status?: string;
    reassignFromCity?: boolean;
  },
) {
  return await apiPostJson<CityIntelligence>(`/api/admin/cities/${encodeURIComponent(cityId)}/pincodes`, payload);
}

export async function addBatchCityPincodes(
  cityId: string,
  payload: {
    pincodes?: string[];
    items?: Array<{ pincode: string; areaName?: string; district?: string; baseFee?: number; surgeMultiplier?: number; status?: string }>;
    areaName?: string;
    baseFee?: number;
    surgeMultiplier?: number;
    status?: string;
    reassignFromCity?: boolean;
  },
) {
  return await apiPostJson<CityIntelligence>(`/api/admin/cities/${encodeURIComponent(cityId)}/pincodes/batch`, payload);
}

export async function updateCityPincode(
  cityId: string,
  pincode: string,
  payload: { areaName?: string; baseFee?: number; surgeMultiplier?: number; status?: string },
) {
  return await apiPutJson<CityIntelligence>(`/api/admin/cities/${encodeURIComponent(cityId)}/pincodes/${encodeURIComponent(pincode)}`, payload);
}

export async function deleteCityPincode(cityId: string, pincode: string) {
  return await apiDeleteJson<CityIntelligence>(`/api/admin/cities/${encodeURIComponent(cityId)}/pincodes/${encodeURIComponent(pincode)}`);
}

export async function assignPartnerPincodes(
  partnerId: string,
  payload: string[] | { servicePincodes: string[]; pincode?: string; city?: string; state?: string },
) {
  const body = Array.isArray(payload)
    ? { servicePincodes: payload, pincodes: payload, ...(payload[0] ? { pincode: payload[0] } : {}) }
    : payload;
  return await apiPostJson<any>(`/api/admin/partners/${encodeURIComponent(partnerId)}/assign-pincodes`, body);
}

export async function assignRiderPincodes(
  riderId: string,
  payload: string[] | { operatingPincodes: string[]; pincode?: string; city?: string; state?: string },
) {
  const body = Array.isArray(payload)
    ? { operatingPincodes: payload, pincodes: payload, ...(payload[0] ? { pincode: payload[0] } : {}) }
    : payload;
  return await apiPostJson<any>(`/api/admin/riders/${encodeURIComponent(riderId)}/assign-pincodes`, body);
}

export type ZomatoDispatchConfig = {
  wave1RadiusKm: number;
  wave2RadiusKm: number;
  wave3RadiusKm: number;
  wave1TimeoutSec: number;
  wave2TimeoutSec: number;
  architecture?: string;
};

export type LiveWaveItem = {
  rideId: string;
  orderId?: string;
  orderCode?: string;
  currentWave: number;
  tierLabel: string;
  waveCaptainsCount: number;
  dispatchedAt: string;
};

export type LiveWavesResponse = {
  activeCount: number;
  liveWaves: LiveWaveItem[];
};

export async function fetchDispatchConfig(): Promise<ZomatoDispatchConfig> {
  return await apiGetJson<ZomatoDispatchConfig>("/api/admin/dispatch/config");
}

export async function updateDispatchConfig(payload: Partial<ZomatoDispatchConfig>): Promise<ZomatoDispatchConfig> {
  return await apiPatchJson<ZomatoDispatchConfig>("/api/admin/dispatch/config", payload);
}

export async function fetchLiveWaves(): Promise<LiveWavesResponse> {
  return await apiGetJson<LiveWavesResponse>("/api/admin/dispatch/live-waves");
}

// =========================================================================
// Hierarchical State -> City -> Pincode Analytics & Command Center V2 API
// =========================================================================

export type CitiesTimeframe = "today" | "yesterday" | "7d" | "30d" | "this_month" | "all";

export interface CitiesFilters {
  timeframe: CitiesTimeframe;
  dateFrom?: string;
  dateTo?: string;
  state: string;
  tier: string;
  status: string;
  q: string;
}

export const DEFAULT_CITIES_FILTERS: CitiesFilters = {
  timeframe: "all",
  dateFrom: "",
  dateTo: "",
  state: "all",
  tier: "all",
  status: "all",
  q: "",
};

export interface StateHierarchySummary {
  id: string;
  state: string;
  code: string;
  region: string;
  tier: string;
  status: string;
  capital: string;
  citiesCount: number;
  liveCities: number;
  pincodesCount: number;
  partners: number;
  riders: number;
  customers: number;
  orders: number;
  deliveredOrders: number;
  gmv: number;
  commission: number;
  partnerPayout: number;
  riderPayout: number;
}

export interface CityLeaderboardPartner {
  rank: number;
  id: string;
  name: string;
  city: string;
  state: string;
  pincode: string;
  servicePincodes: string[];
  phone: string;
  rating: number;
  partnerTrack: string;
  usesOwnRiders: boolean;
  gmv: number;
  payout: number;
  orders: number;
  cancellationRate: number;
}

export interface CityLeaderboardCaptain {
  rank: number;
  id: string;
  riderId: string;
  name: string;
  city: string;
  state: string;
  pincode: string;
  pincodes: string[];
  phone: string;
  vehicle: string;
  plate: string;
  liveState: string;
  rating: number;
  deliveries: number;
  earnings: number;
}

export interface CityLeaderboardCustomer {
  rank: number;
  id: string;
  name: string;
  phone: string;
  city: string;
  state: string;
  pincode: string;
  spend: number;
  orders: number;
  isVip: boolean;
}

export interface PincodeHierarchyRow {
  pincode: string;
  areaName: string;
  district: string;
  cityId: string;
  city: string;
  state: string;
  tier: string;
  status: string;
  baseFee: number;
  surgeMultiplier: number;
  partnersCount: number;
  ridersCount: number;
  onlineRidersCount: number;
  customersCount: number;
  orders: number;
  delivered: number;
  gmv: number;
  topPartner: CityLeaderboardPartner | null;
  topRider: CityLeaderboardCaptain | null;
  topCustomer: CityLeaderboardCustomer | null;
}

export type CityCommandEntry = Omit<
  CityIntelligence,
  "financials" | "topPartners" | "topRiders" | "topCustomers" | "recentOrders"
> & {
  district?: string;
  pincodeDetails?: Array<{
    pincode: string;
    areaName?: string;
    district?: string;
    status?: string;
    baseFee?: number;
    surgeMultiplier?: number;
  }>;
  financials: CityFinancials & {
    netProfit: number;
    platformFees: number;
    refundsAmount: number;
    refundCount: number;
  };
  topPartners: CityLeaderboardPartner[];
  topRiders: CityLeaderboardCaptain[];
  topCustomers: CityLeaderboardCustomer[];
  partnerList: CityPartner[];
  riderList: CityCaptain[];
  customerList: Array<CityCustomer & { state?: string; pincode?: string; isVip?: boolean }>;
  recentOrders: Array<{
    id: string;
    code: string;
    customer: string;
    partner: string;
    rider: string;
    amount: number;
    status: string;
    placedAt: string;
  }>;
};

export interface CitiesCommandDataset {
  filtersApplied: {
    timeframe: string;
    dateFrom: string | null;
    dateTo: string | null;
    state: string;
    tier: string;
    status: string;
    q: string;
  };
  kpis: {
    operating_states_cities: { value: number; isCount: boolean; statesCount: number; liveCities: number };
    serviceable_pincodes: { value: number; isCount: boolean; activePincodes: number };
    city_gmv: { value: number; isCount: boolean; orders: number; delivered: number };
    city_margin: { value: number; isCount: boolean; netProfit: number };
    city_partners: { value: number; isCount: boolean; activePartners: number };
    city_fleet: { value: number; isCount: boolean; onlineRiders: number };
  };
  states: StateHierarchySummary[];
  cities: CityCommandEntry[];
  pincodeHierarchy: PincodeHierarchyRow[];
  charts: {
    cityComparison: Array<{
      id: string;
      city: string;
      state: string;
      gmv: number;
      commission: number;
      orders: number;
      delivered: number;
      pincodes: number;
    }>;
    dailyTrend: Array<{
      date: string;
      sales: number;
      commission: number;
      orders: number;
      delivered: number;
    }>;
    stateShare: Array<{
      label: string;
      value: number;
      orders: number;
    }>;
  };
  leaderboards: {
    partners: CityLeaderboardPartner[];
    riders: CityLeaderboardCaptain[];
    customers: CityLeaderboardCustomer[];
  };
}

export interface CityDeepDashboard {
  city: CityCommandEntry;
  pincodes: PincodeHierarchyRow[];
  charts: {
    dailyTrend: Array<{
      date: string;
      sales: number;
      commission: number;
      orders: number;
      delivered: number;
    }>;
    pincodeComparison: Array<{
      pincode: string;
      areaName: string;
      gmv: number;
      orders: number;
      stores: number;
      riders: number;
    }>;
  };
  leaderboards: {
    partners: CityLeaderboardPartner[];
    riders: CityLeaderboardCaptain[];
    customers: CityLeaderboardCustomer[];
  };
}

export interface PincodeLookupResponse extends Partial<PincodeHierarchyRow> {
  found: boolean;
  pincode: string;
  message?: string;
}

export interface CitiesKpiDrilldownResponse {
  ok: boolean;
  kpiKey: string;
  title: string;
  headlineValue: number;
  isCountHeadline: boolean;
  formulaText: string;
  components: Array<{
    label: string;
    amount: number;
    isCount?: boolean;
    tone: "positive" | "negative" | "neutral";
  }>;
  dayBreakdown: Array<{
    date: string;
    count: number;
    amount: number;
  }>;
  cityBreakdown: Array<{
    city: string;
    count: number;
    amount: number;
  }>;
  columns: Array<{ key: string; label: string }>;
  rows: Array<Record<string, any>>;
  totalRows: number;
}

function buildCitiesQueryParams(filters: Partial<CitiesFilters>): Record<string, string> {
  const params: Record<string, string> = {};
  if (filters.timeframe) params["timeframe"] = filters.timeframe;
  if (filters.dateFrom) params["date_from"] = filters.dateFrom;
  if (filters.dateTo) params["date_to"] = filters.dateTo;
  if (filters.state && filters.state !== "all") params["state"] = filters.state;
  if (filters.tier && filters.tier !== "all") params["tier"] = filters.tier;
  if (filters.status && filters.status !== "all") params["status"] = filters.status;
  if (filters.q && filters.q.trim()) params["q"] = filters.q.trim();
  return params;
}

export async function fetchCitiesCommand(filters: Partial<CitiesFilters> = {}): Promise<CitiesCommandDataset> {
  return await apiGetJson<CitiesCommandDataset>("/api/admin/cities/command", {
    params: buildCitiesQueryParams(filters),
  });
}

export async function fetchCityDeepDashboard(
  cityId: string,
  filters: Partial<Pick<CitiesFilters, "timeframe" | "dateFrom" | "dateTo">> = {},
): Promise<CityDeepDashboard> {
  return await apiGetJson<CityDeepDashboard>(`/api/admin/cities/${encodeURIComponent(cityId)}/360`, {
    params: buildCitiesQueryParams(filters),
  });
}

export async function fetchCitiesKpiDetail(
  kpiKey: string,
  filters: Partial<CitiesFilters> = {},
  search = "",
  limit = 300,
): Promise<CitiesKpiDrilldownResponse> {
  return await apiGetJson<CitiesKpiDrilldownResponse>(`/api/admin/cities/kpi/${encodeURIComponent(kpiKey)}`, {
    params: {
      ...buildCitiesQueryParams(filters),
      ...(search.trim() ? { search: search.trim() } : {}),
      limit,
    },
  });
}

export async function lookupPincodeHierarchy(pincode: string): Promise<PincodeLookupResponse> {
  return await apiGetJson<PincodeLookupResponse>(`/api/admin/cities/lookup-pincode/${encodeURIComponent(pincode.trim())}`);
}


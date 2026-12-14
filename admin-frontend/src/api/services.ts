/**
 * Master Services Catalog + Revenue & Rider Intelligence API Client
 *
 * GET /api/admin/services/intelligence   -> Master services with Revenue & Assigned Riders
 * GET /api/admin/services/stats          -> Top service KPI metrics
 * GET /api/admin/services/{id}/360       -> Full 360 service intelligence
 * GET /api/admin/services                -> Master platform catalog
 * GET /api/admin/services/categories     -> Service categories
 * GET /api/admin/partner-services        -> Partner-specific rate cards
 * PATCH /api/admin/partner-services/{id}/status -> Partner service governance
 * POST/PUT/DELETE /api/admin/services    -> Master service management
 */
import { apiGetJson, apiPostJson, apiPutJson, apiPatchJson, apiDeleteJson } from "@/api/core/transport";

export type ServiceRider = {
  riderId: string;
  name: string;
  phone: string;
  vehicle: string;
  plate: string;
  rating: number;
  liveState: "Online" | "On delivery" | "Offline";
  tripsForThisService: number;
  earningsForThisService: number;
};

export type ServiceFinancials = {
  grossRevenue: number;
  platformCommission: number;
  partnerEarnings: number;
  riderEarnings: number;
  totalOrders: number;
  completedOrders: number;
  inProgressOrders: number;
  cancelledOrders: number;
  aov: number;
};

export type OfferingPartnerInfo = {
  id?: string;
  partnerId: string;
  partnerName: string;
  city: string;
  price: number;
  basePrice: number;
  turnaroundHours: number;
  expressAvailable?: boolean;
  status: string;
  enabled: boolean;
  ordersCount: number;
  revenue: number;
};

export type ServiceIntelligence = {
  id: string;
  name: string;
  category: string;
  categoryId: string;
  unit: string;
  basePrice: number;
  expressPrice?: number;
  description: string;
  turnaroundHours?: number;
  sla: string;
  status: "Active" | "Inactive" | "Archived";
  image?: string;
  icon?: string;
  popular?: boolean;
  minQuantity?: number;
  expressAvailable?: boolean;
  priceSpread?: {
    min: number;
    avg: number;
    max: number;
  };
  stageFunnel?: {
    placed: number;
    pickedUp: number;
    processing: number;
    delivered: number;
    cancelled: number;
  };
  areaStats?: Array<{
    city: string;
    totalOrders: number;
    completedOrders: number;
    grossRevenue: number;
  }>;
  syncHealth?: {
    inAdminDb: boolean;
    inPublicCatalog: boolean;
    partnerRateCardsCount: number;
  };
  financials: ServiceFinancials;
  assignedRiders: ServiceRider[];
  partnerStoresCount: number;
  totalPartnerStores?: number;
  partnerAdoptionRate?: number;
  offeringPartners?: OfferingPartnerInfo[];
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

export type CategoryIntelligence = {
  id: string;
  name: string;
  slug: string;
  description: string;
  icon: string;
  status: "Active" | "Inactive";
  sortOrder: number;
  totalServices: number;
  activeServices: number;
  inactiveServices: number;
  totalOrders: number;
  completedOrders: number;
  grossRevenue: number;
  avgBasePrice: number;
  avgSlaHours: number;
  offeringPartnersCount: number;
  totalPartnerStores: number;
  partnerAdoptionRate: number;
  topServiceName: string;
};

export type AreaWiseServiceStat = {
  city: string;
  totalOrders: number;
  completedOrders: number;
  grossRevenue: number;
  topService: string;
  topServiceOrders: number;
  topServiceRevenue: number;
  partnerCount: number;
};

export type ServiceStats = {
  totalServices: number;
  activeServices?: number;
  inactiveServices?: number;
  totalCategories?: number;
  totalServiceRevenue: number;
  totalOrdersDelivered: number;
  topGrossingService: string;
  topGrossingRevenue: number;
  topOrderService?: string;
  topOrderServiceOrders?: number;
  topCategory?: string;
  topCategoryRevenue?: number;
  averageAdoptionRate?: number;
  activeRidersDispatching: number;
  activePartnerStores: number;
  areaWiseStats?: AreaWiseServiceStat[];
};

export type LaundryService = {
  id: string;
  name: string;
  category: string;
  categoryId: string;
  unit: string;
  price: number;
  description: string;
  image: string;
  sla: string;
  cities: number;
  ordersPerWeek: number;
  status: "Active" | "Inactive" | "Archived";
};

export type ServiceCategory = {
  id: string;
  name: string;
  description?: string;
  icon?: string;
  services: number;
  status: "Active" | "Inactive";
};

export type PartnerServiceRow = {
  id: string;
  partnerId: string;
  partnerName: string;
  city: string;
  masterServiceId: string;
  name: string;
  category: string;
  price: number;
  unit: string;
  turnaroundHours: number;
  expressAvailable: boolean;
  minQuantity: number;
  status: "Active" | "Disabled" | "Suspended" | "Pending Approval" | "Rejected";
  enabled: boolean;
  ordersCount: number;
  revenue: number;
  updatedAt: string;
  pendingApproval?: boolean;
  approvalStatus?: "pending" | "approved" | "rejected";
  rejectionReason?: string;
};

export type PartnerApprovalRequest = {
  id?: string;
  _id?: string;
  requestId: string;
  partnerId: string;
  businessName: string;
  requestType:
    | "profile_update"
    | "name_update"
    | "bank_update"
    | "pan_update"
    | "kyc_update"
    | "service_create"
    | "service_update"
    | string;
  targetId?: string;
  requestedChanges: Record<string, any>;
  reason: string;
  status: "pending" | "approved" | "rejected";
  submittedAt: string;
  reviewedAt?: string | null;
  reviewedBy?: string | null;
  rejectionReason?: string | null;
  createdAt?: string;
  updatedAt?: string;
};

type BackendService = {
  _id: string;
  name: string;
  categoryId: string;
  unit?: string;
  price?: number;
  image?: string;
  description?: string;
  status?: string;
  turnaroundHours?: number;
};

type BackendCategory = {
  _id: string;
  name: string;
  description?: string;
  icon?: string;
  status?: string;
};

/** GET /api/admin/services/intelligence — returns services with real revenue & rider allocations */
export async function fetchServicesIntelligence(): Promise<ServiceIntelligence[]> {
  try {
    const res = await apiGetJson<ServiceIntelligence[]>("/api/admin/services/intelligence");
    return Array.isArray(res) ? res : [];
  } catch (err) {
    console.error("fetchServicesIntelligence error:", err);
    return [];
  }
}

/** GET /api/admin/services/stats */
export async function fetchServiceStats(): Promise<ServiceStats> {
  try {
    return await apiGetJson<ServiceStats>("/api/admin/services/stats");
  } catch {
    return {
      totalServices: 0,
      totalServiceRevenue: 0,
      totalOrdersDelivered: 0,
      topGrossingService: "—",
      topGrossingRevenue: 0,
      topCategory: "—",
      topCategoryRevenue: 0,
      activeRidersDispatching: 0,
      activePartnerStores: 0,
      areaWiseStats: [],
    };
  }
}

/** GET /api/admin/services/{id}/360 */
export async function fetchService360(id: string): Promise<ServiceIntelligence> {
  return await apiGetJson<ServiceIntelligence>(`/api/admin/services/${encodeURIComponent(id)}/360`);
}

export async function fetchServices(): Promise<LaundryService[]> {
  try {
    const [services, categories] = await Promise.all([
      apiGetJson<BackendService[]>("/api/admin/services"),
      apiGetJson<BackendCategory[]>("/api/admin/services/categories"),
    ]);
    const categoryName = new Map((categories || []).map((c) => [c._id, c.name]));
    return (services || []).map((s) => ({
      id: s._id,
      name: s.name,
      category: categoryName.get(s.categoryId) ?? "Laundry",
      categoryId: s.categoryId,
      unit: s.unit || "kg",
      price: s.price || 0,
      description: s.description || "",
      image: s.image || "",
      sla: s.turnaroundHours ? `${s.turnaroundHours} hrs` : "24-48 hrs",
      cities: 1,
      ordersPerWeek: 0,
      status: (s.status as any) || "Active",
    }));
  } catch {
    return [];
  }
}

export async function fetchServiceCategories(): Promise<ServiceCategory[]> {
  try {
    const [services, categories] = await Promise.all([
      apiGetJson<BackendService[]>("/api/admin/services"),
      apiGetJson<BackendCategory[]>("/api/admin/services/categories"),
    ]);
    const countByCategory = new Map<string, number>();
    for (const s of services || []) {
      countByCategory.set(s.categoryId, (countByCategory.get(s.categoryId) ?? 0) + 1);
    }
    return (categories || []).map((c) => ({
      id: c._id,
      name: c.name,
      description: c.description || "",
      icon: c.icon === "Sparkles" || c.icon === "sparkles" ? "Layers" : (c.icon || "Layers"),
      services: countByCategory.get(c._id) ?? 0,
      status: (c.status as any) || "Active",
    }));
  } catch {
    return [];
  }
}

export async function fetchPartnerServices(params?: { partnerId?: string; city?: string }): Promise<PartnerServiceRow[]> {
  try {
    const q = new URLSearchParams();
    if (params?.partnerId) q.set("partnerId", params.partnerId);
    if (params?.city && params.city !== "all") q.set("city", params.city);
    const endpoint = `/api/admin/partner-services${q.toString() ? `?${q.toString()}` : ""}`;
    const res = await apiGetJson<PartnerServiceRow[]>(endpoint);
    return Array.isArray(res) ? res : [];
  } catch {
    return [];
  }
}

export async function togglePartnerServiceStatus(serviceId: string, action: "activate" | "suspend" | "disable" | "enable") {
  return await apiPatchJson<any>(`/api/admin/partner-services/${serviceId}/status`, { action });
}

export async function fetchCategoryIntelligence(): Promise<CategoryIntelligence[]> {
  try {
    const res = await apiGetJson<CategoryIntelligence[]>("/api/admin/services/categories/intelligence");
    return Array.isArray(res) ? res : [];
  } catch (err) {
    console.error("fetchCategoryIntelligence error:", err);
    return [];
  }
}

export async function deletePartnerServiceRate(serviceId: string): Promise<{ ok: boolean }> {
  return await apiDeleteJson<{ ok: boolean }>(`/api/admin/partner-services/${encodeURIComponent(serviceId)}`);
}
export async function updatePartnerServiceRate(
  serviceId: string,
  payload: {
    price?: number;
    turnaroundHours?: number;
    minQuantity?: number;
    expressAvailable?: boolean;
    enabled?: boolean;
  },
) {
  return await apiPutJson<any>(`/api/admin/partner-services/${encodeURIComponent(serviceId)}`, payload);
}

export async function syncMasterServiceToPartners(
  serviceId: string,
  overridePrice: boolean = false,
): Promise<{ ok: boolean; masterServiceId: string; serviceName: string; totalPartners: number; created: number; updated: number }> {
  return await apiPostJson<{ ok: boolean; masterServiceId: string; serviceName: string; totalPartners: number; created: number; updated: number }>(
    `/api/admin/services/${encodeURIComponent(serviceId)}/sync-to-partners`,
    { overridePrice },
  );
}

export async function createService(payload: {
  name: string;
  category?: string;
  categoryId?: string;
  price?: number;
  expressPrice?: number;
  partnerManaged?: boolean;
  unit?: string;
  description?: string;
  image?: string;
  icon?: string;
  turnaroundHours?: number;
  status?: string;
  popular?: boolean;
  minQuantity?: number;
  expressAvailable?: boolean;
  syncToPartners?: boolean;
}) {
  const numericPrice = Number(payload.price || 0);
  return await apiPostJson<BackendService>("/api/admin/services", {
    name: payload.name,
    categoryId: payload.categoryId || payload.category,
    category: payload.category,
    price: numericPrice,
    expressPrice: payload.expressPrice,
    partnerManaged: payload.partnerManaged ?? numericPrice <= 0,
    unit: payload.unit || "pc",
    description: payload.description || "",
    image: payload.image || "",
    icon: payload.icon || "Layers",
    turnaroundHours: payload.turnaroundHours || 24,
    status: payload.status || "Active",
    popular: Boolean(payload.popular),
    minQuantity: payload.minQuantity || 1,
    expressAvailable: Boolean(payload.expressAvailable),
    syncToPartners: Boolean(payload.syncToPartners),
  });
}

export async function updateService(
  id: string,
  payload: Partial<{
    name: string;
    category?: string;
    categoryId?: string;
    price: number;
    expressPrice?: number;
    partnerManaged?: boolean;
    unit: string;
    description: string;
    status: string;
    sla?: string;
    turnaroundHours?: number;
    image?: string;
    icon?: string;
    minQuantity?: number;
    expressAvailable?: boolean;
    popular?: boolean;
    syncToPartners?: boolean;
  }>,
) {
  return await apiPutJson<BackendService>(`/api/admin/services/${encodeURIComponent(id)}`, payload);
}

export async function toggleServiceStatus(
  id: string,
  status: "Active" | "Inactive",
): Promise<BackendService> {
  return await apiPatchJson<BackendService>(`/api/admin/services/${encodeURIComponent(id)}/status`, { status });
}

export async function bulkServiceAction(
  serviceIds: string[],
  action: "activate" | "deactivate" | "sync" | "delete",
  overridePrice: boolean = false,
): Promise<{
  ok: boolean;
  action: string;
  requested: number;
  processed: number;
  deletedPartnerServices: number;
  errors: string[];
}> {
  return await apiPostJson("/api/admin/services/bulk-action", {
    serviceIds,
    action,
    overridePrice,
  });
}

export async function deleteService(id: string): Promise<{
  ok: boolean;
  serviceId?: string;
  name?: string;
  deletedPartnerServices?: number;
  updatedPartners?: number;
}> {
  return await apiDeleteJson(`/api/admin/services/${encodeURIComponent(id)}`);
}

export async function createCategory(payload: { name: string; description?: string; icon?: string; status?: string }) {
  return await apiPostJson<BackendCategory>("/api/admin/services/categories", payload);
}

export async function updateCategory(
  id: string,
  payload: Partial<{ name: string; description: string; icon: string; status: "Active" | "Inactive"; sortOrder: number }>,
) {
  return await apiPutJson<BackendCategory>(`/api/admin/services/categories/${encodeURIComponent(id)}`, payload);
}

export async function deleteCategory(id: string): Promise<{ ok: boolean; categoryId?: string; name?: string }> {
  return await apiDeleteJson(`/api/admin/services/categories/${encodeURIComponent(id)}`);
}

export async function fetchPartnerApprovalRequests(status: string = "pending"): Promise<PartnerApprovalRequest[]> {
  const res = await apiGetJson<{ ok: boolean; count: number; requests: PartnerApprovalRequest[] }>(
    `/api/admin/partner-approvals?status=${encodeURIComponent(status)}`
  );
  return res?.requests || [];
}

export async function approvePartnerRequest(requestId: string): Promise<{ ok: boolean; message: string }> {
  return await apiPostJson<{ ok: boolean; message: string }>(
    `/api/admin/partner-approvals/${encodeURIComponent(requestId)}/approve`,
    {}
  );
}

export async function rejectPartnerRequest(requestId: string, reason: string): Promise<{ ok: boolean; message: string }> {
  return await apiPostJson<{ ok: boolean; message: string }>(
    `/api/admin/partner-approvals/${encodeURIComponent(requestId)}/reject`,
    { reason }
  );
}

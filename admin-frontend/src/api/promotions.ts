import { apiGetJson, apiPostJson, apiPutJson, apiDeleteJson } from "./core/transport";

export interface AdminStory {
  _id: string;
  id: string;
  title: string;
  tagline: string;
  badge: string;
  badgeBg: string;
  gradient: string;
  icon: string;
  imageUrl?: string;
  points: string[];
  ctaText: string;
  ctaAction: string;
  actionType: "external_link" | "internal_route" | "share" | "google_form";
  audience: "riders" | "customers" | "partners" | "all";
  priority: number;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface AdminBanner {
  _id: string;
  id: string;
  title: string;
  subtitle: string;
  sponsorName?: string;
  imageUrl?: string;
  badge: string;
  badgeColor: string;
  theme: string;
  rewardAmount: number;
  ctaText: string;
  ctaLink: string;
  actionType: "reward_scratch" | "external_link" | "google_form" | "internal_route";
  audience: "order_tracking" | "riders" | "customers" | "partners" | "all";
  priority: number;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface BlogLinkItem {
  label: string;
  url: string;
}

export interface AdminBlog {
  _id: string;
  id: string;
  slug: string;
  title: string;
  excerpt: string;
  content: string;
  category: string;
  coverImage: string;
  videoUrl?: string;
  author: string;
  authorRole: string;
  readTime: string;
  links?: BlogLinkItem[];
  ctaText?: string;
  ctaUrl?: string;
  seoTitle?: string;
  metaDescription?: string;
  focusKeywords?: string;
  isSlider: boolean;
  isFeatured: boolean;
  priority: number;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface AdminCareerJob {
  _id?: string;
  id: string;
  slug?: string;
  title: string;
  department: string;
  location: string;
  workMode?: string;
  type: string;
  openingsCount?: number;
  experience: string;
  qualification?: string;
  salaryRange?: string;
  salaryMin?: number | null;
  salaryMax?: number | null;
  applicationDeadline?: string;
  applyUrl?: string;
  hiringManager?: string;
  skills?: string[];
  requirements?: string[];
  responsibilities: string[];
  benefits?: string[];
  desc: string;
  priority?: number;
  applicantsCount?: number;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export async function uploadPromotionsMedia(
  base64Image: string,
  kind: string = "promotions_media"
): Promise<string> {
  const res = await apiPostJson<{ url: string }>("/api/admin/promotions/upload", {
    image: base64Image,
    kind,
  });
  return res.url;
}

// --------------------------------------------------------------------------
// Stories Endpoints
// --------------------------------------------------------------------------

export async function fetchAdminStories(): Promise<AdminStory[]> {
  const remote = await apiGetJson<AdminStory[]>("/api/admin/promotions/stories");
  return Array.isArray(remote) ? remote : [];
}

export async function createAdminStory(payload: Omit<AdminStory, "_id" | "id">): Promise<AdminStory> {
  return await apiPostJson<AdminStory>("/api/admin/promotions/stories", payload);
}

export async function updateAdminStory(
  id: string,
  payload: Partial<AdminStory>
): Promise<AdminStory> {
  return await apiPutJson<AdminStory>(`/api/admin/promotions/stories/${encodeURIComponent(id)}`, payload);
}

export async function deleteAdminStory(id: string): Promise<{ ok: boolean }> {
  return await apiDeleteJson<{ ok: boolean }>(`/api/admin/promotions/stories/${encodeURIComponent(id)}`);
}

// --------------------------------------------------------------------------
// Banners Endpoints
// --------------------------------------------------------------------------

export async function fetchAdminBanners(): Promise<AdminBanner[]> {
  const remote = await apiGetJson<AdminBanner[]>("/api/admin/promotions/banners");
  return Array.isArray(remote) ? remote : [];
}

export async function createAdminBanner(payload: Omit<AdminBanner, "_id" | "id">): Promise<AdminBanner> {
  return await apiPostJson<AdminBanner>("/api/admin/promotions/banners", payload);
}

export async function updateAdminBanner(
  id: string,
  payload: Partial<AdminBanner>
): Promise<AdminBanner> {
  return await apiPutJson<AdminBanner>(`/api/admin/promotions/banners/${encodeURIComponent(id)}`, payload);
}

export async function deleteAdminBanner(id: string): Promise<{ ok: boolean }> {
  return await apiDeleteJson<{ ok: boolean }>(`/api/admin/promotions/banners/${encodeURIComponent(id)}`);
}

// --------------------------------------------------------------------------
// Blogs & Hero Sliders Endpoints
// --------------------------------------------------------------------------

export async function fetchAdminBlogs(): Promise<AdminBlog[]> {
  const remote = await apiGetJson<AdminBlog[]>("/api/admin/promotions/blogs");
  return Array.isArray(remote) ? remote : [];
}

export async function createAdminBlog(payload: Omit<AdminBlog, "_id" | "id">): Promise<AdminBlog> {
  return await apiPostJson<AdminBlog>("/api/admin/promotions/blogs", payload);
}

export async function updateAdminBlog(
  id: string,
  payload: Partial<AdminBlog>
): Promise<AdminBlog> {
  return await apiPutJson<AdminBlog>(`/api/admin/promotions/blogs/${encodeURIComponent(id)}`, payload);
}

export async function deleteAdminBlog(id: string): Promise<{ ok: boolean }> {
  return await apiDeleteJson<{ ok: boolean }>(`/api/admin/promotions/blogs/${encodeURIComponent(id)}`);
}

// --------------------------------------------------------------------------
// Careers & Open Positions CMS
// --------------------------------------------------------------------------

export async function fetchAdminCareerJobs(): Promise<AdminCareerJob[]> {
  const remote = await apiGetJson<AdminCareerJob[]>("/api/admin/careers/jobs");
  return Array.isArray(remote) ? remote : [];
}

export async function createAdminCareerJob(
  payload: Omit<AdminCareerJob, "_id" | "id"> & { id?: string }
): Promise<any> {
  return await apiPostJson<any>("/api/admin/careers/jobs", payload);
}

export async function updateAdminCareerJob(
  id: string,
  payload: Partial<AdminCareerJob>
): Promise<any> {
  return await apiPutJson<any>(`/api/admin/careers/jobs/${encodeURIComponent(id)}`, payload);
}

export async function deleteAdminCareerJob(id: string): Promise<{ ok: boolean }> {
  return await apiDeleteJson<{ ok: boolean }>(`/api/admin/careers/jobs/${encodeURIComponent(id)}`);
}

// --------------------------------------------------------------------------
// Website SEO Pages CMS (Live Googlebot & AI Search Sync)
// --------------------------------------------------------------------------

export interface AdminSeoPage {
  slug: string;
  navLabel: string;
  schemaType: string;
  seoTitle: string;
  metaDescription: string;
  focusKeywords: string;
  headline: string;
  intro: string;
  extraContent: string;
  updatedAt?: string;
  canonicalUrl?: string;
}

export async function fetchAdminSeoPages(): Promise<AdminSeoPage[]> {
  const remote = await apiGetJson<AdminSeoPage[]>("/api/admin/seo/pages");
  return Array.isArray(remote) ? remote : [];
}

export async function updateAdminSeoPage(
  slug: string,
  payload: Partial<AdminSeoPage>
): Promise<AdminSeoPage> {
  return await apiPutJson<AdminSeoPage>(`/api/admin/seo/pages/${encodeURIComponent(slug)}`, payload);
}

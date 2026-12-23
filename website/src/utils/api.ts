/**
 * QuickPress Public Website API Client Utility
 * Seamlessly resolves API endpoints for localhost, custom domains, and production.
 */

export function getApiBaseUrl(): string {
  const envUrl = (import.meta as any).env?.VITE_API_BASE_URL || (import.meta as any).env?.VITE_API_URL;
  if (envUrl && typeof envUrl === "string" && envUrl.trim()) {
    return envUrl.trim().replace(/\/+$/, "");
  }

  if (typeof window !== "undefined") {
    const host = window.location.hostname;
    if ((host === "localhost" || host === "127.0.0.1") && (import.meta as any).env?.DEV === true) {
      return "http://localhost:8000";
    }
  }

  return "https://api.withquickpress.com";
}

export function apiUrl(path: string): string {
  const base = getApiBaseUrl();
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  return `${base}${cleanPath}`;
}


/**
 * Map Loader Compatibility Module (Option 1: MapLibre 3D + OSRM Stack)
 *
 * Rider app renders all in-app maps via WebGL MapLibre GL (`maplibre-engine.ts`)
 * and backend `/api/maps/*` proxies (Google Routes / OSRM), avoiding Capacitor WebView
 * HTTP-referrer blocks ("This page can't load Google Maps correctly").
 */

let authFailed = false;

if (typeof window !== "undefined") {
  (window as unknown as { gm_authFailure?: () => void }).gm_authFailure = () => {
    authFailed = true;
  };
}

export function googleMapsBrowserKey(): string {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
  return (env["VITE_GOOGLE_MAPS_API_KEY"] ?? "").trim();
}

export function isGoogleMapsConfigured(): boolean {
  // Option 1: Disabled in Rider WebView so MapLibre 3D + OSRM always owns rendering cleanly.
  if (authFailed) return false;
  return false;
}

export function loadGoogleMaps(): Promise<boolean> {
  return Promise.resolve(false);
}

/**
 * Google Maps JavaScript API loader (100% Google Maps Platform rendering).
 *
 * Uses `VITE_GOOGLE_MAPS_API_KEY` (and optional `VITE_GOOGLE_MAPS_MAP_ID` for
 * Google Cloud Vector 3D styling). Server-side Maps work (geocoding, places,
 * routes, matrix) goes through the FastAPI `/api/maps/*` proxy.
 */

type MapsGlobal = {
  maps?: {
    Map?: unknown;
    Polyline?: unknown;
    OverlayView?: unknown;
    Geocoder?: unknown;
  };
};

let loadPromise: Promise<boolean> | null = null;
let authFailed = false;
let authErrorReason: string | null = null;
const authListeners = new Set<(reason: string) => void>();

if (typeof window !== "undefined") {
  const prevFailure = (window as unknown as { gm_authFailure?: () => void }).gm_authFailure;
  (window as unknown as { gm_authFailure?: () => void }).gm_authFailure = () => {
    authFailed = true;
    authErrorReason = "Google Maps authorization failed (check API key, billing, or domain referrer).";
    authListeners.forEach((cb) => {
      try {
        cb(authErrorReason!);
      } catch {
        /* ignore listener errors */
      }
    });
    prevFailure?.();
  };
}

export function googleMapsBrowserKey(): string {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
  return (env["VITE_GOOGLE_MAPS_API_KEY"] ?? "").trim();
}

export function googleMapsMapId(): string | undefined {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
  const id = (env["VITE_GOOGLE_MAPS_MAP_ID"] ?? "").trim();
  return id.length > 0 ? id : undefined;
}

export function isGoogleMapsConfigured(): boolean {
  return googleMapsBrowserKey().length > 0 && !authFailed;
}

export function getGoogleMapsAuthError(): string | null {
  if (!googleMapsBrowserKey()) {
    return "Google Maps API key (VITE_GOOGLE_MAPS_API_KEY) is not configured.";
  }
  return authFailed ? authErrorReason : null;
}

export function subscribeGoogleMapsAuthError(cb: (reason: string) => void): () => void {
  authListeners.add(cb);
  if (authFailed && authErrorReason) cb(authErrorReason);
  return () => {
    authListeners.delete(cb);
  };
}

/**
 * Loads the Google Maps JavaScript SDK once (with `places`, `marker`, and
 * `geometry` libraries) and resolves `true` when `google.maps.Map` is ready.
 */
export function loadGoogleMaps(): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);
  if (authFailed) return Promise.resolve(false);

  const key = googleMapsBrowserKey();
  if (!key) return Promise.resolve(false);

  const existing = (window as unknown as { google?: MapsGlobal }).google;
  if (existing?.maps?.Map) {
    return Promise.resolve(true);
  }

  if (loadPromise) return loadPromise;

  loadPromise = new Promise<boolean>((resolve) => {
    const callbackName = "__quickpressMapsReady";
    (window as unknown as Record<string, unknown>)[callbackName] = () => {
      resolve(!authFailed);
    };

    const existingScript = document.querySelector<HTMLScriptElement>(
      'script[data-qp-google-maps="1"]'
    );
    if (existingScript) {
      const checkTimer = window.setInterval(() => {
        const g = (window as unknown as { google?: MapsGlobal }).google;
        if (authFailed) {
          window.clearInterval(checkTimer);
          resolve(false);
        } else if (g?.maps?.Map) {
          window.clearInterval(checkTimer);
          resolve(true);
        }
      }, 100);
      window.setTimeout(() => {
        window.clearInterval(checkTimer);
        if (!((window as unknown as { google?: MapsGlobal }).google?.maps?.Map)) {
          resolve(false);
        }
      }, 10000);
      return;
    }

    const script = document.createElement("script");
    script.dataset["qpGoogleMaps"] = "1";
    script.src =
      `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}` +
      `&loading=async&libraries=places,marker,geometry&callback=${callbackName}`;
    script.async = true;
    script.defer = true;
    script.onerror = () => {
      loadPromise = null;
      resolve(false);
    };
    document.head.appendChild(script);
  });

  return loadPromise;
}

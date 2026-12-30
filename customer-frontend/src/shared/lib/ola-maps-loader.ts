/**
 * Ola Maps Style & Gateway URL Loader (100% Ola Maps Platform).
 *
 * Uses QuickPress's cached OAuth2 backend gateway (`/api/maps/ola/style.json`)
 * so no API keys or OAuth secrets are bundled in client JS, APKs, or local `.env`.
 */

let mapErrorReason: string | null = null;
const errorListeners = new Set<(reason: string) => void>();

export function olaApiBaseUrl(): string {
  const winCfg =
    typeof window !== "undefined"
      ? (window as unknown as { __QUICKPRESS_CONFIG__?: { API_BASE_URL?: string } })
          .__QUICKPRESS_CONFIG__?.API_BASE_URL
      : "";
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
  const raw = (winCfg || env["VITE_API_BASE_URL"] || env["VITE_API_URL"] || "https://api.withquickpress.com").trim();
  return raw.replace(/\/+$/, "");
}

export function olaStyleUrl(theme: "day" | "night" = "day"): string {
  const base = olaApiBaseUrl();
  return `${base}/api/maps/ola/style.json?theme=${theme === "night" ? "night" : "day"}`;
}

export function isOlaMapsConfigured(): boolean {
  return olaApiBaseUrl().length > 0 && !mapErrorReason;
}

export function getOlaMapsError(): string | null {
  return mapErrorReason;
}

export function notifyOlaMapsError(reason: string): void {
  mapErrorReason = reason || "Unable to load map tiles right now.";
  errorListeners.forEach((cb) => {
    try {
      cb(mapErrorReason!);
    } catch {
      /* ignore listener errors */
    }
  });
}

export function clearOlaMapsError(): void {
  mapErrorReason = null;
}

export function subscribeOlaMapsError(cb: (reason: string) => void): () => void {
  errorListeners.add(cb);
  if (mapErrorReason) cb(mapErrorReason);
  return () => {
    errorListeners.delete(cb);
  };
}


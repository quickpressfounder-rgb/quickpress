/**
 * The single transport every QuickPress app uses to reach the backend.
 *
 *   UI screen → service module (`@backend/<app>/…`) → apiRequest() → transport
 *
 * Two transports exist behind the same signature:
 *   • mock  — the in-memory dev router, loaded lazily and only in development
 *   • http  — real FastAPI, used as soon as VITE_API_BASE_URL is configured
 *
 * Because the switch happens here, replacing mocks with FastAPI touches no
 * screen, no component and no service signature.
 */

import { apiBaseUrl, apiTimeoutMs, appEnvironment, isApiConfigured } from "../customer/api/config";
import { isOnline } from "../customer/api/network";
import { ApiError } from "./errors";
import { emitAccountRestricted, parseRestrictionErrorPayload } from "./account-restriction";
import { activeSessionRole, readToken } from "./session-store";
import { recordApiCall } from "./api-inspector";

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export type QueryParams = Record<string, string | number | boolean | undefined | null>;

export type RequestOptions = {
  params?: QueryParams | undefined;
  body?: unknown;
  headers?: Record<string, string> | undefined;
  signal?: AbortSignal | undefined;
  timeoutMs?: number | undefined;
  /** Skip attaching the stored bearer token (used by /api/auth/* calls). */
  anonymous?: boolean | undefined;
};

export type TransportMode = "http";

export function transportMode(): TransportMode {
  return "http";
}

function withQuery(path: string, params?: QueryParams): string {
  const entries = Object.entries(params ?? {}).filter(
    ([, value]) => value !== undefined && value !== null && value !== "",
  );
  if (entries.length === 0) return path;
  const search = new URLSearchParams();
  for (const [key, value] of entries) search.set(key, String(value));
  return `${path}?${search.toString()}`;
}

const PRODUCTION_FALLBACK_URL = "https://api.withquickpress.com";

async function executeFetchWithFallback(
  targetBase: string,
  method: HttpMethod,
  fullPath: string,
  options: RequestOptions,
  token: string | null,
  signal: AbortSignal,
): Promise<Response> {
  const cleanBase = targetBase
    .replace(/^http:\/\/api\.withquickpress\.com/i, PRODUCTION_FALLBACK_URL)
    .replace(/\/+$/, "");

  const fetchOpts: RequestInit = {
    method,
    headers: {
      Accept: "application/json",
      ...(options.body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
    signal,
  };

  try {
    return await fetch(`${cleanBase}${fullPath}`, fetchOpts);
  } catch (err) {
    const isAbort =
      (err instanceof DOMException && err.name === "AbortError") ||
      (err as any)?.name === "AbortError";
    if (isAbort) throw err;

    // If local dev target (http://localhost:8000) is unreachable, fall back to live production gateway
    const isLocalTarget = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(cleanBase);
    if (isLocalTarget) {
      return await fetch(`${PRODUCTION_FALLBACK_URL}${fullPath}`, fetchOpts);
    }
    throw err;
  }
}

async function httpRequest<T>(
  method: HttpMethod,
  path: string,
  options: RequestOptions,
): Promise<T> {
  if (!isOnline()) throw new ApiError("offline", "Device is offline");

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? apiTimeoutMs());
  const external = options.signal;
  const forward = () => controller.abort();
  external?.addEventListener("abort", forward);

  const token = options.anonymous ? null : readToken();
  const fullPath = withQuery(path, options.params);

  try {
    const response = await executeFetchWithFallback(
      apiBaseUrl(),
      method,
      fullPath,
      options,
      token,
      controller.signal,
    );

    if (response.status === 401) {
      let msg = "Session expired";
      const termHeader = response.headers.get("X-Session-Terminated");
      try {
        const errJson = await response.json();
        if (errJson && typeof errJson.detail === "string" && errJson.detail.trim()) {
          msg = errJson.detail.trim();
        }
      } catch {}
      if (termHeader === "other_device" && !msg.toLowerCase().includes("another device")) {
        msg = "Session terminated: this Captain ID was logged in on another device.";
      }
      throw new ApiError("unauthorized", msg, 401);
    }
    if (response.status === 404) throw new ApiError("not-found", `${path} not found`, 404);
    if (response.status === 403) {
      let forbiddenMsg = "Access restricted";
      try {
        const errorData = await response.json();
        const restriction = parseRestrictionErrorPayload(errorData, activeSessionRole() || "rider");
        if (restriction) {
          emitAccountRestricted(restriction);
          throw new ApiError("http", restriction.message, 403, restriction);
        }
        if (typeof errorData?.detail === "string") {
          forbiddenMsg = errorData.detail;
        } else if (errorData?.detail?.message) {
          forbiddenMsg = String(errorData.detail.message);
        }
      } catch (err) {
        if (err instanceof ApiError) throw err;
      }
      throw new ApiError("http", forbiddenMsg, 403);
    }
    if (!response.ok) {
      let message = `${method} ${path} failed with ${response.status}`;
      try {
        const errorJson = await response.json();
        if (errorJson && typeof errorJson === "object") {
          if (typeof errorJson.detail === "string") {
            message = errorJson.detail;
          } else if (typeof errorJson.message === "string") {
            message = errorJson.message;
          } else if (Array.isArray(errorJson.detail) && errorJson.detail[0]?.msg) {
            message = errorJson.detail[0].msg;
          }
        }
      } catch {}
      throw new ApiError("http", message, response.status);
    }
    if (response.status === 204) return undefined as T;

    try {
      return (await response.json()) as T;
    } catch {
      throw new ApiError("parse", `${method} ${path} returned invalid JSON`);
    }
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (!isOnline()) throw new ApiError("offline", "Device went offline");
    if (
      (error instanceof DOMException && error.name === "AbortError") ||
      (error as any)?.name === "AbortError"
    ) {
      throw new ApiError("timeout", `${method} ${path} timed out. Please retry.`);
    }
    const reason = (error as any)?.message ? ` (${(error as any).message})` : "";
    console.error(`[transport] ${method} ${path} failed:`, error);
    throw new ApiError("network", `${method} ${path} could not reach the server${reason}`);
  } finally {
    clearTimeout(timeout);
    external?.removeEventListener("abort", forward);
  }
}

/**
 * Perform an API call. Identical contract in mock and live mode.
 *
 *   const order = await apiRequest<Order>("POST", "/api/orders", { body: payload });
 */
export async function apiRequest<T>(
  method: HttpMethod,
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const mode = "http";
  const startedAt = Date.now();
  const fullPath = withQuery(path, options.params);
  try {
    const runOnce = () => httpRequest<T>(method, path, options);

    let result: T;
    try {
      result = await runOnce();
    } catch (error) {
      const isNonRetryableAuth =
        path.endsWith("/refresh") ||
        path.includes("/auth/login") ||
        path.includes("/auth/otp") ||
        path.includes("/auth/verify") ||
        path.includes("/auth/phone") ||
        path.includes("/auth/google");

      const isTransientRetryable =
        error instanceof ApiError &&
        (error.kind === "network" || error.kind === "timeout") &&
        (method === "GET" || path.includes("/auth/phone/send-otp") || path.includes("/auth/check-registered"));

      if (isTransientRetryable) {
        await new Promise((resolve) => setTimeout(resolve, 600));
        result = await runOnce();
      } else {
        // Token expired → rotate the JWT once with the refresh token, then retry.
        const retryable =
          !options.anonymous &&
          error instanceof ApiError &&
          error.kind === "unauthorized" &&
          !isNonRetryableAuth;
        if (!retryable) throw error;
        const { refreshSession } = await import("./auth-service");
        const refreshed = await refreshSession();
        if (!refreshed) throw error;
        result = await runOnce();
      }
    }
    recordApiCall({
      method,
      path: fullPath,
      mode,
      role: activeSessionRole(),
      durationMs: Date.now() - startedAt,
      ok: true,
    });
    return result;
  } catch (error) {
    recordApiCall({
      method,
      path: fullPath,
      mode,
      role: activeSessionRole(),
      durationMs: Date.now() - startedAt,
      ok: false,
      status: error instanceof ApiError ? (error.status ?? undefined) : undefined,
      error: error instanceof Error ? error.message : String(error),
    });
    throw error;
  }
}

export const apiGetJson = <T>(path: string, options?: RequestOptions) =>
  apiRequest<T>("GET", path, options ?? {});
export const apiPostJson = <T>(path: string, body?: unknown, options?: RequestOptions) =>
  apiRequest<T>("POST", path, { ...(options ?? {}), body });
export const apiPutJson = <T>(path: string, body?: unknown, options?: RequestOptions) =>
  apiRequest<T>("PUT", path, { ...(options ?? {}), body });
export const apiPatchJson = <T>(path: string, body?: unknown, options?: RequestOptions) =>
  apiRequest<T>("PATCH", path, { ...(options ?? {}), body });
export const apiDeleteJson = <T>(path: string, options?: RequestOptions) =>
  apiRequest<T>("DELETE", path, options ?? {});
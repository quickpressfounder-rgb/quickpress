/**
 * One error type for every QuickPress API call, mock or real.
 *
 * Screens render `error.userMessage`; they never need to know whether the
 * failure came from the mock router or a live FastAPI response.
 */

import type { AccountRestrictionInfo } from "./account-restriction";

export type ApiErrorKind =
  | "offline"
  | "timeout"
  | "network"
  | "http"
  | "parse"
  | "unconfigured"
  | "unauthorized"
  | "not-found"
  | "validation"
  | "conflict"
  | "cancelled";

export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  readonly status: number | null;
  readonly restriction?: AccountRestrictionInfo | undefined;

  constructor(
    kind: ApiErrorKind,
    message: string,
    status: number | null = null,
    restriction?: AccountRestrictionInfo,
  ) {
    super(message);
    this.name = "ApiError";
    this.kind = kind;
    this.status = status;
    this.restriction = restriction;
  }

  /** Copy suitable for showing in an error state. */
  get userMessage(): string {
    if (this.restriction?.message) {
      return this.restriction.message;
    }
    switch (this.kind) {
      case "offline":
        return "You're offline. Reconnect to load the latest updates.";
      case "timeout":
        return "That took too long. Please try again.";
      case "network":
        return "We couldn't reach QuickPress. Please try again.";
      case "unauthorized":
        return "Your session expired. Please sign in again.";
      case "not-found":
        return "We couldn't find that anymore.";
      case "validation":
        return sanitizeUserErrorMessage(
          this.message,
          "Please check the details and try again.",
        );
      case "conflict":
        return sanitizeUserErrorMessage(
          this.message,
          "That action is no longer possible.",
        );
      case "cancelled":
        return sanitizeUserErrorMessage(
          this.message,
          "This operation was cancelled.",
        );
      case "http":
        if (this.status && this.status >= 500) {
          return "QuickPress is having a moment. Please try again.";
        }
        return sanitizeUserErrorMessage(
          this.message,
          "We couldn't load this right now.",
        );
      default:
        return "Something went wrong. Please try again.";
    }
  }
}

const TECHNICAL_ERROR_PATTERNS: RegExp[] = [
  /\b(?:TypeError|ReferenceError|SyntaxError|RangeError|URIError|EvalError)\b/i,
  /cannot read propert|cannot set propert|is not a function|is not defined|undefined is not|null is not an object/i,
  /failed to fetch|networkerror|load failed|fetch failed|net::err_|err_internet_disconnected|econn|enotfound|etimedout|ehostunreach/i,
  /unexpected token|returned invalid json|failed with 5\d\d|failed with 404/i,
  /request_denied|permission_denied|console\.cloud\.google|googleapis|postgresql|psycopg|mongodb|supabase|redis|nginx|traceback|pydantic|starlette|fastapi|uvicorn|internal server error/i,
  /https?:\/\/[^\s]+/i,
  /\.(?:tsx?|jsx?|mjs|py)(?::\d+)?/i,
];

/** Replace internal/technical messages with calm user-safe copy. */
export function sanitizeUserErrorMessage(
  raw: string | null | undefined,
  fallback = "Something went wrong. Please try again.",
): string {
  const cleaned = String(raw || "").trim();
  if (!cleaned) return fallback;
  if (cleaned.length > 220 || cleaned.includes("\n") || cleaned.includes("{") || cleaned.includes("}")) {
    return fallback;
  }
  for (const pattern of TECHNICAL_ERROR_PATTERNS) {
    if (pattern.test(cleaned)) {
      if (/fetch|network|timeout|offline|econn|enotfound|err_/i.test(cleaned)) {
        return "Connection issue. Please check your internet and try again.";
      }
      return fallback;
    }
  }
  return cleaned;
}

export function isApiError(value: unknown): value is ApiError {
  return value instanceof ApiError;
}

/** Best-effort user copy for any thrown value. */
export function errorMessageOf(value: unknown, fallback = "Something went wrong. Please try again."): string {
  if (value instanceof ApiError) return value.userMessage;
  if (value instanceof Error && value.message) {
    return sanitizeUserErrorMessage(value.message, fallback);
  }
  return fallback;
}
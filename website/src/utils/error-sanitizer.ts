const WEBSITE_TECHNICAL_PATTERNS: RegExp[] = [
  /\b(?:TypeError|ReferenceError|SyntaxError|RangeError|URIError|EvalError)\b/i,
  /cannot read propert|cannot set propert|is not a function|is not defined|undefined is not|null is not an object/i,
  /failed to fetch|networkerror|load failed|fetch failed|net::err_|econn|enotfound|etimedout|ehostunreach/i,
  /unexpected token|invalid json|internal server error|postgresql|psycopg|mongodb|supabase|redis|nginx|traceback|pydantic|starlette|fastapi|uvicorn/i,
  /https?:\/\/[^\s]+/i,
  /\.(?:tsx?|jsx?|mjs|py)(?::\d+)?/i,
];

/** Prevent raw runtime or server errors from ever reaching public website UI. */
export function sanitizeWebsiteError(
  err: unknown,
  fallback = "Unable to complete this right now. Please try again in a moment.",
): string {
  const raw =
    err instanceof Error
      ? err.message
      : typeof err === "string"
        ? err
        : "";
  const cleaned = raw.trim();
  if (!cleaned) return fallback;
  if (cleaned.length > 220 || cleaned.includes("\n") || cleaned.includes("{") || cleaned.includes("}")) {
    return fallback;
  }
  for (const pattern of WEBSITE_TECHNICAL_PATTERNS) {
    if (pattern.test(cleaned)) {
      if (/fetch|network|timeout|econn|enotfound|err_/i.test(cleaned)) {
        return "Connection looks unstable. Please check your internet and try again.";
      }
      return fallback;
    }
  }
  return cleaned;
}


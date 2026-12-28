import * as Sentry from "@sentry/tanstackstart-react";
import "@/shared/lib/error-capture";

import { consumeLastCapturedError } from "@/shared/lib/error-capture";
import { renderErrorPage } from "@/shared/lib/error-page";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  const captured = consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`);
  console.error(captured);
  if (Sentry.getClient()) {
    Sentry.captureException(captured);
  }
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown; error?: unknown; status?: unknown };
    return (
      (payload.unhandled === true && payload.message === "HTTPError") ||
      (payload.unhandled === true && payload.status === 500) ||
      (payload.error === true && payload.status === 500)
    );
  } catch {
    return false;
  }
}

function withNoStoreHtmlHeaders(request: Request, response: Response): Response {
  const url = new URL(request.url);
  const isAssetRequest =
    url.pathname.startsWith("/assets/") ||
    /\.(?:mjs|js|css|map|png|jpg|jpeg|webp|svg|ico|woff2?)$/i.test(url.pathname);
  const contentType = response.headers.get("content-type") ?? "";

  // Never let an asset/chunk request fall back to SSR HTML (prevents MIME chunk-load crashes).
  if (isAssetRequest && contentType.includes("text/html")) {
    return new Response("Asset not found", {
      status: 404,
      headers: {
        "content-type": "text/plain; charset=utf-8",
        "cache-control": "no-store, no-cache, must-revalidate",
      },
    });
  }

  // Never cache HTML documents at browser or Cloudflare edge so chunk hashes stay fresh after deploy.
  if (contentType.includes("text/html")) {
    const headers = new Headers(response.headers);
    headers.set("cache-control", "no-store, no-cache, must-revalidate, max-age=0");
    headers.set("pragma", "no-cache");
    headers.set("cdn-cache-control", "no-store");
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  }

  return response;
}

export default Sentry.wrapFetchWithSentry({
  async fetch(request: Request, env?: unknown, ctx?: unknown) {
    try {
      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      const normalized = await normalizeCatastrophicSsrResponse(response);
      return withNoStoreHtmlHeaders(request, normalized);
    } catch (error) {
      console.error(error);
      if (Sentry.getClient()) {
        Sentry.captureException(error);
      }
      return new Response(renderErrorPage(), {
        status: 500,
        headers: {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "no-store, no-cache, must-revalidate, max-age=0",
        },
      });
    }
  },
});

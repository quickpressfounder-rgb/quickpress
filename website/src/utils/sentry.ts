/**
 * Sentry Browser Error, Trace & Replay instrumentation for QuickPress Public Website.
 * Reads VITE_SENTRY_DSN from build environment (no hardcoded secrets).
 */

import * as Sentry from "@sentry/react";

const rawDsn = (import.meta.env.VITE_SENTRY_DSN || "").trim();
const rawEnv = (import.meta.env.VITE_APP_ENV || import.meta.env.MODE || "production").trim();

let initialized = false;

export function initWebsiteSentry(): void {
  if (initialized || !rawDsn || typeof window === "undefined") return;
  initialized = true;

  Sentry.init({
    dsn: rawDsn,
    environment: rawEnv,
    integrations: [
      Sentry.browserTracingIntegration(),
      Sentry.replayIntegration({
        maskAllText: true,
        maskAllInputs: true,
        blockAllMedia: true,
      }),
    ],
    tracePropagationTargets: [
      "localhost",
      /^\/api\//,
      /^https:\/\/(?:[\w-]+\.)?withquickpress\.com(?:\/|$)/,
    ],
    tracesSampleRate: rawEnv === "production" ? 0.2 : 1.0,
    replaysSessionSampleRate: 0.05,
    replaysOnErrorSampleRate: 1.0,
    initialScope: {
      tags: {
        app: "website",
      },
    },
    ignoreErrors: [
      "ResizeObserver loop limit exceeded",
      "ResizeObserver loop completed with undelivered notifications",
      "Non-Error promise rejection captured",
      "NetworkError when attempting to fetch resource",
      "Failed to fetch",
      "AbortError",
    ],
  });
}

export const WebsiteErrorBoundary = Sentry.ErrorBoundary;


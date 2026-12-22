import * as Sentry from "@sentry/tanstackstart-react";

const envMap = (import.meta.env ?? {}) as Record<string, string | boolean | undefined>;
const rawDsn = envMap["VITE_SENTRY_DSN"];
const dsn = typeof rawDsn === "string" ? rawDsn.trim() : "";

const rawAppEnv = envMap["VITE_APP_ENV"];
const environment =
  typeof rawAppEnv === "string" && rawAppEnv.trim()
    ? rawAppEnv.trim()
    : envMap["PROD"]
      ? "production"
      : "development";

export function initSentryClient(): void {
  if (!dsn || Sentry.getClient()) return;

  Sentry.init({
    dsn,
    environment,
    tracesSampleRate: environment === "development" ? 1.0 : 0.2,
    tracePropagationTargets: [
      "localhost",
      /^\/api\//,
      /^https:\/\/(?:[\w-]+\.)?withquickpress\.com(?:\/|$)/,
      /^https:\/\/(?:[\w-]+\.)?quickpress\.online(?:\/|$)/,
    ],
    replaysSessionSampleRate: 0.05,
    replaysOnErrorSampleRate: 1.0,
    integrations: [
      Sentry.replayIntegration({
        maskAllInputs: true,
      }),
    ],
    ignoreErrors: [
      "Minified React error #418",
      "Minified React error #423",
      "Minified React error #425",
      "Hydration failed",
      "ResizeObserver loop limit exceeded",
      "OneSignal",
    ],
    initialScope: {
      tags: {
        app: "partner-portal",
        runtime: "browser",
      },
    },
  });
}

initSentryClient();


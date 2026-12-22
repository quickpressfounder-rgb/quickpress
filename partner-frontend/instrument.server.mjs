import * as fs from "node:fs";
import * as path from "node:path";
import * as Sentry from "@sentry/tanstackstart-react";

function readSentryDsn() {
  const fromEnv = (process.env.SENTRY_DSN || process.env.VITE_SENTRY_DSN || "").trim();
  if (fromEnv) return fromEnv;

  for (const rel of [".env", "../.env"]) {
    try {
      const filePath = path.resolve(process.cwd(), rel);
      if (!fs.existsSync(filePath)) continue;
      const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || line.startsWith("#")) continue;
        if (line.startsWith("SENTRY_DSN=") || line.startsWith("VITE_SENTRY_DSN=")) {
          const val = line.slice(line.indexOf("=") + 1).trim().replace(/^['"]|['"]$/g, "");
          if (val) return val;
        }
      }
    } catch {
      // Ignore unreadable env files during bootstrap.
    }
  }
  return "";
}

export function initSentryServer() {
  if (Sentry.getClient()) return;
  const dsn = readSentryDsn();
  if (!dsn) return;

  const environment =
    process.env.APP_ENV || process.env.VITE_APP_ENV || process.env.NODE_ENV || "production";

  Sentry.init({
    dsn,
    environment,
    tracesSampleRate: environment === "production" ? 0.2 : 1.0,
    tracePropagationTargets: [
      "localhost",
      /^\/api\//,
      /^https:\/\/(?:[\w-]+\.)?withquickpress\.com(?:\/|$)/,
      /^https:\/\/(?:[\w-]+\.)?quickpress\.online(?:\/|$)/,
    ],
    initialScope: {
      tags: {
        app: "partner-portal",
        runtime: "nitro-ssr",
      },
    },
  });
}

initSentryServer();


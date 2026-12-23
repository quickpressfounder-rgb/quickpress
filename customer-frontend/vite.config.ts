// QuickPress Customer Web App Vite Configuration
// Bundles TanStack Start, React 19, Tailwind CSS v4, Nitro, and TypeScript path aliases.
//
// ISOLATED APPLICATION
// --------------------
// The Customer app is self-contained: every module it compiles lives under
// ./src (API clients in ./src/api, shared UI/types in ./src/shared).
import { fileURLToPath } from "node:url";
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import { sentryTanstackStart } from "@sentry/tanstackstart-react/vite";

const resolvePath = (relative: string) =>
  fileURLToPath(new URL(relative, import.meta.url));

// Production deploy target: set NITRO_PRESET=node-server to emit a Node.js server build.
const nitroPreset = process.env["NITRO_PRESET"];
const sentryAuthToken = process.env["SENTRY_AUTH_TOKEN"];

export default defineConfig({
  ...(nitroPreset ? { nitro: { preset: nitroPreset } } : {}),
  plugins: [
    ...sentryTanstackStart({
      org: "quickpress-technologies-privat",
      project: "quickpress",
      telemetry: false,
      ...(sentryAuthToken
        ? { authToken: sentryAuthToken }
        : {
            sourcemaps: {
              upload: false,
              injectDebugIds: false,
            },
          }),
    }),
  ],
  tanstackStart: {
    srcDirectory: "src",
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
  vite: {
    // Environment files live at the repository root so one .env can configure
    // every app during local development.
    envDir: resolvePath("../"),
    server: {
      proxy: {
        "/api": {
          target: process.env["VITE_API_BASE_URL"] || "https://api.withquickpress.com",
          changeOrigin: true,
          secure: true,
        },
      },
    },
    build: {
      sourcemap: false,
    },
  },
});

// QuickPress Multi-App Vite Configuration
// Bundles TanStack Start, React 19, Tailwind CSS v4, Nitro, and TypeScript path aliases.
//
// PRODUCTION PARTNER ENTRY POINT (default)
// ----------------------------------------
// The root build compiles the production Partner application in ./partner-frontend/src.
//
// APP SWITCH
// ----------
// Override target frontend explicitly via QUICKPRESS_APP:
//   QUICKPRESS_APP=partner  -> Partner App
//   QUICKPRESS_APP=customer -> Customer App
//   QUICKPRESS_APP=admin    -> Admin Console
//   QUICKPRESS_APP=rider    -> Delivery Captain App
import { fileURLToPath } from "node:url";
import { defineConfig } from "@lovable.dev/vite-tanstack-config";

const resolvePath = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));

const explicitApp = process.env["QUICKPRESS_APP"];
const isDevServer = process.argv.includes("dev") || process.argv.includes("serve");
const APP = ["customer", "partner", "rider", "admin"].includes(explicitApp ?? "")
  ? (explicitApp as "customer" | "partner" | "rider" | "admin")
  : isDevServer
    ? "customer"
    : "partner";
const APP_SRC_DIR = `${APP}-frontend/src`;
const PARTNER_SRC = resolvePath(`./${APP_SRC_DIR}/`);



export default defineConfig({
  tanstackStart: {
    // Build the selected isolated application source directory.
    srcDirectory: APP_SRC_DIR,
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    server: { entry: "server" },
  },

  vite: {
    cacheDir: resolvePath(`./node_modules/.vite-${APP}`),
    optimizeDeps: {
      exclude: ["@capacitor/app", "@capacitor/core", "@capacitor/android"],
    },
    build: {
      target: "es2022",
      sourcemap: false,
      cssCodeSplit: true,
      assetsInlineLimit: 4096,
      chunkSizeWarningLimit: 800,
      rollupOptions: {
        output: {
          manualChunks(id: string) {
            if (id.includes("node_modules")) {
              if (id.includes("react") || id.includes("react-dom") || id.includes("scheduler")) {
                return "vendor-react";
              }
              if (id.includes("@tanstack")) {
                return "vendor-tanstack";
              }
              if (id.includes("lucide-react") || id.includes("@radix-ui")) {
                return "vendor-ui";
              }
              if (id.includes("socket.io-client")) {
                return "vendor-socket";
              }
              if (id.includes("recharts")) {
                return "vendor-charts";
              }
            }
            return undefined;
          },
        },
      },
    },
    resolve: {
      alias: [
        { find: /^@\//, replacement: PARTNER_SRC },
      ],
    },
  },
});

import { createFileRoute, redirect } from "@tanstack/react-router";
import { CaptainPermissionsScreen } from "../screens/CaptainPermissionsScreen";
import { readSession } from "../api/core/session-store";
import { requireRiderSession, resolvePostAuthDestination } from "../lib/auth-guard";
import {
  areAllCaptainPermissionsGranted,
  setCaptainPermissionsCompleted,
} from "../lib/captain-device-opt";

export const Route = createFileRoute("/permissions")({
  validateSearch: (search: Record<string, unknown>): { manage?: boolean; next?: string } => ({
    ...(search?.["manage"] === true || search?.["manage"] === "true" || search?.["manage"] === "1"
      ? { manage: true }
      : {}),
    ...(typeof search?.["next"] === "string" && search["next"].startsWith("/")
      ? { next: search["next"] }
      : {}),
  }),
  beforeLoad: ({ search }) => {
    requireRiderSession();
    if (typeof window !== "undefined") {
      const isManual = Boolean(search?.manage) || window.location.search.includes("manage=true");
      if (!isManual && areAllCaptainPermissionsGranted()) {
        setCaptainPermissionsCompleted();
        const sess = readSession("rider") || readSession();
        const dest = search?.next && search.next !== "/permissions" ? search.next : resolvePostAuthDestination(sess);
        if (dest && dest !== "/permissions") {
          throw redirect({ to: dest as any });
        }
      }
    }
  },
  head: () => ({
    meta: [
      { title: "Captain Duty & Device Permissions — QuickPress" },
      {
        name: "description",
        content: "Configure background GPS, floating bubble, and sirens for QuickPress Captain.",
      },
    ],
  }),
  component: CaptainPermissionsScreen,
});

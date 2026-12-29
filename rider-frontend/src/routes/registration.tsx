import { createFileRoute, redirect } from "@tanstack/react-router";
import { RiderRegistrationScreen } from "../screens/RiderRegistrationScreen";
import { readSession } from "../api/core/session-store";
import { isRiderApproved, isRiderOnboarded, requireRiderSession } from "../lib/auth-guard";
import { areAllCaptainPermissionsGranted } from "../lib/captain-device-opt";

export const Route = createFileRoute("/registration")({
  validateSearch: (search: Record<string, unknown>): { resubmit?: boolean; edit?: boolean; ref?: string } => ({
    ...(search?.["resubmit"]
      ? {
          resubmit:
            search["resubmit"] === true ||
            search["resubmit"] === "true" ||
            search["resubmit"] === "1",
        }
      : {}),
    ...(search?.["edit"]
      ? {
          edit:
            search["edit"] === true ||
            search["edit"] === "true" ||
            search["edit"] === "1",
        }
      : {}),
    ...(typeof search?.["ref"] === "string" ? { ref: search["ref"] } : {}),
  }),
  beforeLoad: ({ search }: { search: { resubmit?: boolean; edit?: boolean; ref?: string } }) => {
    requireRiderSession();
    if (typeof window === "undefined") return;
    if (!areAllCaptainPermissionsGranted()) {
      throw redirect({ to: "/permissions", search: { next: "/registration" } as any });
    }
    const sess = readSession("rider") || readSession();

    // If already approved, DO NOT open registration form -> go to dashboard!
    if (isRiderApproved(sess)) {
      throw redirect({ to: "/dashboard" });
    }

    // If already submitted registration -> go to verification page unless explicitly resubmitting or correcting!
    if (isRiderOnboarded(sess) && !search?.resubmit && !search?.edit) {
      throw redirect({ to: "/verification" });
    }
  },
  head: () => ({
    meta: [
      { title: "Captain Registration — QuickPress" },
      {
        name: "description",
        content: "QuickPress Captain Delivery Partner KYC & Registration",
      },
    ],
  }),
  component: RiderRegistrationScreen,
});

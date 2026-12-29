import { createFileRoute, redirect } from "@tanstack/react-router";

import { MerchantPermissionsScreen } from "../screens/MerchantPermissionsScreen";
import {
  isPartnerApproved,
  isPartnerOnboarded,
  requirePartnerSession,
} from "../lib/auth-guard";
import { readSession } from "../api/core/session-store";
import { partnerRoutes } from "../navigation/partner-routes";
import {
  areAllMerchantPermissionsGranted,
  setPermissionsOnboardingCompleted,
} from "../lib/merchant-device-opt";

type PermissionsSearch = {
  manage?: boolean;
  next?: string;
};

export const Route = createFileRoute("/permissions")({
  validateSearch: (search: Record<string, unknown>): PermissionsSearch => ({
    ...(search?.["manage"] === true || search?.["manage"] === "true" || search?.["manage"] === "1"
      ? { manage: true }
      : {}),
    ...(typeof search?.["next"] === "string" && search["next"].startsWith("/")
      ? { next: search["next"] }
      : {}),
  }),
  beforeLoad: ({ search }) => {
    requirePartnerSession();
    if (typeof window !== "undefined") {
      const isManual =
        Boolean(search?.manage) ||
        window.location.search.includes("manage=true");
      if (!isManual && areAllMerchantPermissionsGranted()) {
        setPermissionsOnboardingCompleted();
        const sess = readSession("partner");
        const dest = search?.next
          ? search.next
          : !isPartnerOnboarded(sess)
            ? partnerRoutes.registration
            : !isPartnerApproved(sess)
              ? partnerRoutes.registrationSubmitted
              : partnerRoutes.orders;
        throw redirect({ to: dest as any });
      }
    }
  },
  head: () => ({
    meta: [
      { title: "Device Permissions & Background Setup · QuickPress Partner" },
      { name: "description", content: "Configure battery optimization, lockscreen alerts, and sound channels for store orders." },
    ],
  }),
  component: MerchantPermissionsScreen,
});

import { createFileRoute } from "@tanstack/react-router";

import { requirePartnerAuth } from "../lib/auth-guard";
import { PartnerReferScreen } from "../screens/PartnerReferScreen";

export const Route = createFileRoute("/refer")({
  beforeLoad: requirePartnerAuth,
  head: () => ({
    meta: [
      { title: "Refer & Earn · QuickPress Partner" },
      { name: "description", content: "Refer laundromat owners to QuickPress and earn referral rewards directly in your payout cycle." },
      { property: "og:title", content: "Refer & Earn · QuickPress Partner" },
      { property: "og:description", content: "Refer laundromat owners to QuickPress and earn referral rewards directly in your payout cycle." },
    ],
  }),
  component: PartnerReferScreen,
});


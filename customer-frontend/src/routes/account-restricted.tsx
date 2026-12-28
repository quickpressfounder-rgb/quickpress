import { createFileRoute } from "@tanstack/react-router";

import { CustomerRestrictedScreen } from "@/components/auth/CustomerRestrictedScreen";

export const Route = createFileRoute("/account-restricted")({
  head: () => ({
    meta: [
      { title: "Account Notice · QuickPress" },
      {
        name: "description",
        content: "Important status notice regarding your QuickPress account.",
      },
    ],
  }),
  component: CustomerRestrictedScreen,
});


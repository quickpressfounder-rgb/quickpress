import { createFileRoute } from "@tanstack/react-router";

import { RiderSuspendedScreen } from "../screens/RiderSuspendedScreen";

export const Route = createFileRoute("/suspended")({
  head: () => ({
    meta: [
      { title: "Account Notice · QuickPress Captain" },
      {
        name: "description",
        content: "Your QuickPress Captain account requires attention.",
      },
    ],
  }),
  component: RiderSuspendedScreen,
});


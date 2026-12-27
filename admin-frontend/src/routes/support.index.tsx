import { createFileRoute, redirect } from "@tanstack/react-router";

import { requireAdminSession } from "../lib/require-admin-session";

export const Route = createFileRoute("/support/")({
  beforeLoad: () => {
    requireAdminSession();
    throw redirect({
      to: "/support/$desk",
      params: { desk: "customer" },
    });
  },
  component: () => null,
});


import { createFileRoute, redirect } from "@tanstack/react-router";

import { requireAdminSession } from "../lib/require-admin-session";

export const Route = createFileRoute("/emails")({
  beforeLoad: () => {
    requireAdminSession();
    throw redirect({
      to: "/notifications/$role",
      params: { role: "customer" },
      search: { channel: "email" },
    });
  },
  component: () => null,
});

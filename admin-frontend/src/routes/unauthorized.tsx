import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/unauthorized")({
  beforeLoad: () => {
    throw redirect({ to: "/" as any });
  },
  ssr: false,
  component: () => null,
});

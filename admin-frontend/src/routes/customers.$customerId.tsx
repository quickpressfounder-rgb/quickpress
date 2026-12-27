import { createFileRoute } from "@tanstack/react-router";

import { Customer360Workspace } from "../components/customers/Customer360Workspace";
import { adminHead } from "../lib/head";
import { requireAdminSession } from "../lib/require-admin-session";

export const Route = createFileRoute("/customers/$customerId")({
  beforeLoad: requireAdminSession,
  ssr: false,
  head: () =>
    adminHead(
      "Customer 360°",
      "Full Customer 360° governance: spend, discounts, KYC, Wallet (+/-), Loyalty (+/-), Push, WhatsApp, Email, Refunds & History Export."
    ),
  component: Customer360RoutePage,
});

function Customer360RoutePage() {
  const { customerId } = Route.useParams();
  return <Customer360Workspace customerId={customerId} />;
}


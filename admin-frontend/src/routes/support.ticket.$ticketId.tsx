import { createFileRoute } from "@tanstack/react-router";

import { SupportTicketChatWorkspace } from "../components/support/SupportTicketChatWorkspace";
import { adminHead } from "../lib/head";
import { requireAdminSession } from "../lib/require-admin-session";

export const Route = createFileRoute("/support/ticket/$ticketId")({
  beforeLoad: requireAdminSession,
  ssr: false,
  head: ({ params }) =>
    adminHead(
      `Ticket ${params.ticketId}`,
      "Live support conversation, photo uploads & resolution controls"
    ),
  component: SupportTicketRoutePage,
});

function SupportTicketRoutePage() {
  const { ticketId } = Route.useParams();
  return <SupportTicketChatWorkspace ticketId={ticketId} />;
}


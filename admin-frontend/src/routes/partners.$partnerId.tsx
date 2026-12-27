import { createFileRoute } from "@tanstack/react-router";
import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { AdminShell } from "../components/AdminShell";
import { Partner360Workspace } from "../components/partners/Partner360Workspace";
import { adminHead } from "../lib/head";
import { requireAdminSession } from "../lib/require-admin-session";
import { onRealtimeEvent } from "../api/core/socket-client";

export const Route = createFileRoute("/partners/$partnerId")({
  ssr: false,
  beforeLoad: () => requireAdminSession(),
  head: () =>
    adminHead(
      "Store 360° Profile",
      "Full Store 360° operations, instant approval/block/wallet top-up, Track/GST/Fleet, legal photos & order ledger."
    ),
  component: Partner360Page,
});

function Partner360Page() {
  const { partnerId } = Route.useParams();
  const queryClient = useQueryClient();

  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | null = null;
    const refresh = () => {
      if (t) clearTimeout(t);
      t = setTimeout(() => {
        void queryClient.invalidateQueries({ queryKey: ["admin", "partners"] });
      }, 450);
    };
    const u1 = onRealtimeEvent("partner.status_changed", refresh);
    const u2 = onRealtimeEvent("partner:approved", refresh);
    const u3 = onRealtimeEvent("admin:request_updated", refresh);
    return () => {
      if (t) clearTimeout(t);
      u1();
      u2();
      u3();
    };
  }, [queryClient]);

  return (
    <AdminShell
      title={`Store 360° — #${partnerId}`}
      subtitle="Real-time Partner Governance, Wallet Top-Up, KYC/Track/GST/Fleet & Audit History"
    >
      <Partner360Workspace partnerId={partnerId} />
    </AdminShell>
  );
}


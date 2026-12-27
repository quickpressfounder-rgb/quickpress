import { createFileRoute, redirect } from "@tanstack/react-router";

import { SupportDeskWorkspace } from "../components/support/SupportDeskWorkspace";
import { adminHead } from "../lib/head";
import { requireAdminSession } from "../lib/require-admin-session";
import {
  getSupportDeskMeta,
  VALID_SUPPORT_DESKS,
  type SupportDeskKey,
} from "../lib/support-desks";

function resolveDesk(rawDesk?: string): SupportDeskKey {
  const low = String(rawDesk || "customer").toLowerCase();
  if (low === "rider") return "fleet";
  if (VALID_SUPPORT_DESKS.has(low)) return low as SupportDeskKey;
  return "customer";
}

export const Route = createFileRoute("/support/$desk/")({
  beforeLoad: ({ params }) => {
    requireAdminSession();
    const raw = String(params.desk || "").toLowerCase();
    if (raw === "rider") {
      throw redirect({
        to: "/support/$desk",
        params: { desk: "fleet" },
      });
    }
    if (!VALID_SUPPORT_DESKS.has(raw)) {
      throw redirect({
        to: "/support/$desk",
        params: { desk: "customer" },
      });
    }
  },
  ssr: false,
  head: ({ params }) => {
    const meta = getSupportDeskMeta(params.desk);
    return adminHead(meta.label, `${meta.label} operations queue & analytics`);
  },
  component: SupportDeskRoutePage,
});

function SupportDeskRoutePage() {
  const { desk } = Route.useParams();
  return <SupportDeskWorkspace desk={resolveDesk(desk)} />;
}

